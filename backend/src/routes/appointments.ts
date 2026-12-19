import { isLockTimeout, LOCK_BUSY_MESSAGE, lockBarberDay } from "../lib/booking-lock.js";
import { Router, Request, Response } from "express";
import { z } from "zod";
import { pool } from "../db.js";
import { requireJwt, getBarbershopId, getBarbershopScope } from "../middleware/auth.js";
import {
  barbershopHasAutomation,
  cancelReminderForAppointment,
  scheduleReminder2hForAppointment,
  scheduleReminderForAppointment,
} from "../outbound/scheduled-messages.js";
import { updateClientMemoryFromAppointmentEvent } from "../ai/memory/client-memory.js";
import { findForeignRefs, requireTenantRefs, uuidParam } from "../lib/tenant-refs.js";
import { recordAgendaChangeFromAppointment } from "../agenda/record-agenda-change.js";
import { assertBarbershopOpenForSlot } from "../lib/business-hours-guard.js";

const statusEnum = z.enum(["pending", "confirmed", "completed", "cancelled", "no_show"]);
const createBody = z.object({
  client_id: z.string().uuid(),
  barber_id: z.string().uuid(),
  service_id: z.string().uuid().optional(),
  service_ids: z.array(z.string().uuid()).min(1).optional(),
  scheduled_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  scheduled_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
  notes: z.string().optional(),
  barbershop_id: z.string().uuid().optional(),
}).refine((d) => d.service_ids?.length ?? (d.service_id ? 1 : 0) >= 1, { message: "service_id or service_ids (min 1) required" });
const updateBody = z.object({
  status: statusEnum.optional(),
  scheduled_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  scheduled_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).optional(),
  notes: z.string().optional(),
  price: z.number().positive().optional(),
  service_ids: z.array(z.string().uuid()).min(1).optional(),
  completed_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).optional(),
});

/** Effective end: completed+completed_time -> completed_time; else scheduled_time + duration_minutes. cancelled/no_show do not block. */
async function checkSlotConflict(
  barbershopId: string,
  barberId: string,
  date: string,
  time: string,
  durationMinutes: number,
  excludeAppointmentId?: string,
  db: { query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }> } = pool
): Promise<boolean> {
  const [h, m] = time.split(":").map(Number);
  const startMins = h * 60 + m;
  const endMins = startMins + durationMinutes;
  let query = `
    SELECT 1 FROM public.appointments a
    WHERE a.barbershop_id = $1 AND a.barber_id = $2 AND a.scheduled_date = $3::date
      AND a.status NOT IN ('cancelled', 'no_show')
      AND (EXTRACT(EPOCH FROM a.scheduled_time) / 60)::int < $5
      AND (
        CASE
          WHEN a.status = 'completed' AND a.completed_time IS NOT NULL
          THEN (EXTRACT(EPOCH FROM a.completed_time) / 60)::int
          ELSE (EXTRACT(EPOCH FROM a.scheduled_time) / 60)::int + a.duration_minutes
        END
      ) > $4
  `;
  const params: unknown[] = [barbershopId, barberId, date, startMins, endMins];
  if (excludeAppointmentId) {
    params.push(excludeAppointmentId);
    query += ` AND a.id != $${params.length}`;
  }
  const r = await db.query(query, params);
  return r.rows.length > 0;
}

/** Insere todos os serviços do agendamento numa única query (antes: 1 INSERT por serviço, em sequência). */
async function insertAppointmentServices(
  db: { query: (text: string, params?: unknown[]) => Promise<unknown> },
  appointmentId: string,
  snapshots: { service_id: string; name: string; price: number; duration_minutes: number }[]
): Promise<void> {
  if (snapshots.length === 0) return;
  const values: unknown[] = [];
  const tuples = snapshots.map((s, pos) => {
    const base = values.length;
    values.push(appointmentId, s.service_id, s.price, s.duration_minutes, s.name || null, pos);
    return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6})`;
  });
  await db.query(
    `INSERT INTO public.appointment_services (appointment_id, service_id, price, duration_minutes, service_name, position)
     VALUES ${tuples.join(", ")}`,
    values
  );
}

const hhmm = (t: unknown): string => String(t ?? "").slice(0, 5);

export const appointmentsRouter = Router();

appointmentsRouter.use(requireJwt);
appointmentsRouter.param("id", uuidParam);

appointmentsRouter.get("/", async (req: Request, res: Response): Promise<void> => {
  let scope: { single: string } | { all: string[] };
  try {
    scope = await getBarbershopScope(req);
  } catch {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const date = req.query.date as string | undefined;
  const from = req.query.from as string | undefined;
  const to = req.query.to as string | undefined;
  const barber_id = req.query.barber_id as string | undefined;
  const status = req.query.status as string | undefined;
  const search = req.query.search as string | undefined;
  const limit = req.query.limit != null ? Math.min(Math.max(0, parseInt(String(req.query.limit), 10)), 500) : undefined;
  const offset = req.query.offset != null ? Math.max(0, parseInt(String(req.query.offset), 10)) : undefined;

  const isAll = "all" in scope && Array.isArray((scope as { all?: string[] }).all);
  const barbershopIds: string[] = isAll ? (scope as { all: string[] }).all : [(scope as { single: string }).single];
  if (barber_id && !(await requireTenantRefs(res, barbershopIds, { barbers: [barber_id] }))) return;

  let query = `
    SELECT a.id, a.barbershop_id, a.client_id, a.barber_id, a.service_id, a.scheduled_date::text AS scheduled_date, a.scheduled_time,
           a.duration_minutes, a.price, a.commission_amount, a.status, a.notes, a.created_at, a.updated_at,
           a.completed_time, a.completed_at,
           c.name AS client_name, c.phone AS client_phone, c.photo_url AS client_photo_url,
           b.name AS barber_name, b.photo_url AS barber_photo_url,
           ${isAll ? "bs.name AS barbershop_name," : ""}
           (SELECT COALESCE(array_agg(aps.service_id ORDER BY aps.position), ARRAY[]::uuid[]) FROM public.appointment_services aps WHERE aps.appointment_id = a.id) AS service_ids,
           (SELECT COALESCE(array_agg(COALESCE(aps.service_name, s.name) ORDER BY aps.position), ARRAY[]::text[]) FROM public.appointment_services aps LEFT JOIN public.services s ON s.id = aps.service_id WHERE aps.appointment_id = a.id) AS service_names
    FROM public.appointments a
    JOIN public.clients c ON c.id = a.client_id
    JOIN public.barbers b ON b.id = a.barber_id
    LEFT JOIN public.services s ON s.id = a.service_id
    ${isAll ? "JOIN public.barbershops bs ON bs.id = a.barbershop_id" : ""}
    WHERE a.barbershop_id = ANY($1::uuid[])
  `;
  const params: unknown[] = [barbershopIds];
  let paramIdx = 2;
  if (from && to) {
    params.push(from, to);
    query += ` AND a.scheduled_date >= $${paramIdx}::date AND a.scheduled_date <= $${paramIdx + 1}::date`;
    paramIdx += 2;
  } else if (date) {
    params.push(date);
    query += ` AND a.scheduled_date = $${paramIdx}::date`;
    paramIdx += 1;
  }
  if (barber_id) {
    params.push(barber_id);
    query += ` AND a.barber_id = $${paramIdx}`;
    paramIdx += 1;
  }
  if (status) {
    const statuses = status.split(",").map((s) => s.trim()).filter(Boolean);
    if (statuses.length) {
      params.push(statuses);
      query += ` AND a.status = ANY($${paramIdx}::text[])`;
      paramIdx += 1;
    }
  }
  if (search && search.trim()) {
    const term = `%${search.trim()}%`;
    params.push(term, term, term, term);
    query += ` AND (c.name ILIKE $${paramIdx} OR c.phone ILIKE $${paramIdx + 1} OR b.name ILIKE $${paramIdx + 2} OR EXISTS (SELECT 1 FROM public.appointment_services aps LEFT JOIN public.services s ON s.id = aps.service_id WHERE aps.appointment_id = a.id AND COALESCE(aps.service_name, s.name) ILIKE $${paramIdx + 3}))`;
    paramIdx += 4;
  }
  query += " ORDER BY a.scheduled_date, a.scheduled_time";
  if (limit != null) {
    params.push(limit);
    query += ` LIMIT $${paramIdx}`;
    paramIdx += 1;
  }
  if (offset != null) {
    params.push(offset);
    query += ` OFFSET $${paramIdx}`;
  }
  const r = await pool.query(query, params);
  res.json(r.rows);
});

appointmentsRouter.post("/", async (req: Request, res: Response): Promise<void> => {
  let scope: { single: string } | { all: string[] };
  try {
    scope = await getBarbershopScope(req);
  } catch {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const parsed = createBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  let barbershopId: string;
  if ("all" in scope) {
    const bodyBarbershopId = parsed.data.barbershop_id;
    if (!bodyBarbershopId || !scope.all.includes(bodyBarbershopId)) {
      res.status(400).json({ error: "barbershop_id obrigatório e deve ser uma filial da sua conta" });
      return;
    }
    barbershopId = bodyBarbershopId;
  } else {
    barbershopId = scope.single;
  }
  const { client_id, barber_id, scheduled_date, scheduled_time, notes } = parsed.data;
  const serviceIds: string[] = parsed.data.service_ids?.length
    ? parsed.data.service_ids
    : parsed.data.service_id
      ? [parsed.data.service_id]
      : [];
  if (serviceIds.length === 0) {
    res.status(400).json({ error: "service_id or service_ids (min 1) required" });
    return;
  }
  // Leituras independentes em paralelo (antes: 4 idas sequenciais ao banco: refs do tenant [cliente, barbeiro], serviços, comissão).
  // A ordem das respostas de erro é a mesma de antes: tenant (404) → serviços (404).
  const [foreignRefs, serviceRows, barberRow] = await Promise.all([
    findForeignRefs(barbershopId, { clients: [client_id], barbers: [barber_id] }),
    pool.query(
      "SELECT id, name, price, duration_minutes FROM public.services WHERE id = ANY($1::uuid[]) AND barbershop_id = $2",
      [serviceIds, barbershopId]
    ),
    pool.query(
      "SELECT commission_percentage FROM public.barbers WHERE id = $1 AND barbershop_id = $2",
      [barber_id, barbershopId]
    ),
  ]);
  if (foreignRefs.length > 0) {
    const first = foreignRefs[0]!;
    res.status(404).json({
      error: `${first.label}${first.ids.length > 1 ? "s" : ""} não encontrado${first.ids.length > 1 ? "s" : ""}`,
      ids: first.ids,
    });
    return;
  }
  type ServiceRow = { id: string; name: string; price: unknown; duration_minutes: unknown };
  const byId = new Map<string, ServiceRow>(serviceRows.rows.map((r: ServiceRow) => [r.id, r]));
  const missing = serviceIds.filter((id) => !byId.has(id));
  if (missing.length) {
    res.status(404).json({ error: "Service(s) not found", ids: missing });
    return;
  }
  const barberPct = barberRow.rows[0]?.commission_percentage ?? 40;
  let totalPrice = 0;
  let totalDuration = 0;
  const snapshots: { service_id: string; name: string; price: number; duration_minutes: number }[] = [];
  for (const sid of serviceIds) {
    const row = byId.get(sid)!;
    const price = Number(row.price);
    const dur = Number(row.duration_minutes);
    totalPrice += price;
    totalDuration += dur;
    snapshots.push({ service_id: row.id, name: row.name ?? "", price, duration_minutes: dur });
  }
  const commissionAmount = totalPrice * (barberPct / 100);
  const timeNorm = scheduled_time.replace(/^(\d{2}):(\d{2})(:\d{2})?$/, "$1:$2");
  // Dia fechado (business_hours / feriado) ou fora do expediente: recusa com mensagem clara.
  const hoursCheck = await assertBarbershopOpenForSlot(barbershopId, {
    date: scheduled_date,
    time: timeNorm,
    durationMinutes: totalDuration,
  });
  if (!hoursCheck.ok) {
    res.status(400).json({ error: hoursCheck.message, code: hoursCheck.code });
    return;
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await lockBarberDay(client, barber_id, scheduled_date);
    // Mesma conexão da transação (antes: pool.query pegava uma 2ª conexão do pool enquanto esta ficava presa).
    const hasConflict = await checkSlotConflict(
      barbershopId,
      barber_id,
      scheduled_date,
      timeNorm,
      totalDuration,
      undefined,
      client
    );
    if (hasConflict) {
      await client.query("ROLLBACK");
      res.status(409).json({ error: "Horário já ocupado para este barbeiro" });
      return;
    }
    const appResult = await client.query(
      `INSERT INTO public.appointments (barbershop_id, client_id, barber_id, service_id, scheduled_date, scheduled_time, duration_minutes, price, commission_amount, status, notes)
       VALUES ($1, $2, $3, $4, $5::date, $6::time, $7, $8, $9, 'pending', $10)
       RETURNING id, barbershop_id, client_id, barber_id, service_id, scheduled_date, scheduled_time, duration_minutes, price, commission_amount, status, notes, created_at, updated_at`,
      [barbershopId, client_id, barber_id, serviceIds[0], scheduled_date, timeNorm, totalDuration, totalPrice, commissionAmount, notes ?? null]
    );
    const appointment = appResult.rows[0];
    await insertAppointmentServices(client, appointment.id, snapshots);
    await client.query("COMMIT");
    const serviceIdsArr = snapshots.map((s) => s.service_id);
    const serviceNamesArr = snapshots.map((s) => s.name);
    res.status(201).json({ ...appointment, service_ids: serviceIdsArr, service_names: serviceNamesArr });
    void recordAgendaChangeFromAppointment({
      barbershopId,
      appointmentId: appointment.id,
      type: "appointment_created",
      actor: "owner",
    });

    barbershopHasAutomation(barbershopId).then((has) => {
      if (!has) return;
      return pool
        .query<{ client_phone: string; client_name: string | null; barber_name: string; slug: string | null; timezone: string; public_token: string }>(
          `SELECT c.phone AS client_phone, c.name AS client_name, b.name AS barber_name, bs.slug, COALESCE(ais.timezone, 'America/Sao_Paulo') AS timezone, a.public_token
           FROM public.appointments a
           JOIN public.clients c ON c.id = a.client_id
           JOIN public.barbers b ON b.id = a.barber_id
           JOIN public.barbershops bs ON bs.id = a.barbershop_id
           LEFT JOIN public.barbershop_ai_settings ais ON ais.barbershop_id = a.barbershop_id
           WHERE a.id = $1 AND a.barbershop_id = $2`,
          [appointment.id, barbershopId]
        )
        .then(async (r) => {
          const row = r.rows[0];
          if (!row?.public_token) return;
          await scheduleReminderForAppointment({
            barbershopId,
            appointmentId: appointment.id,
            publicToken: row.public_token,
            clientPhone: row.client_phone,
            clientName: row.client_name,
            barberName: row.barber_name,
            serviceNames: serviceNamesArr,
            scheduledDate: scheduled_date,
            scheduledTime: timeNorm,
            slug: row.slug,
            timezone: row.timezone,
          });
          await scheduleReminder2hForAppointment({
            barbershopId,
            appointmentId: appointment.id,
            publicToken: row.public_token,
            clientPhone: row.client_phone,
            clientName: row.client_name,
            barberName: row.barber_name,
            serviceNames: serviceNamesArr,
            scheduledDate: scheduled_date,
            scheduledTime: timeNorm,
            slug: row.slug,
            timezone: row.timezone,
          });
        });
    }).catch(() => {});
  } catch (e) {
    await client.query("ROLLBACK").catch(() => undefined);
    if (isLockTimeout(e)) {
      res.status(409).json({ error: LOCK_BUSY_MESSAGE });
      return;
    }
    throw e;
  } finally {
    client.release();
  }
});

appointmentsRouter.get("/:id", async (req: Request, res: Response): Promise<void> => {
  const barbershopId = getBarbershopId(req);
  const r = await pool.query(
    `SELECT a.*, a.completed_time, a.completed_at, c.name AS client_name, c.phone AS client_phone, c.photo_url AS client_photo_url, b.name AS barber_name, b.photo_url AS barber_photo_url,
            (SELECT COALESCE(array_agg(aps.service_id ORDER BY aps.position), ARRAY[]::uuid[]) FROM public.appointment_services aps WHERE aps.appointment_id = a.id) AS service_ids,
            (SELECT COALESCE(array_agg(COALESCE(aps.service_name, s2.name) ORDER BY aps.position), ARRAY[]::text[]) FROM public.appointment_services aps LEFT JOIN public.services s2 ON s2.id = aps.service_id WHERE aps.appointment_id = a.id) AS service_names
     FROM public.appointments a
     JOIN public.clients c ON c.id = a.client_id
     JOIN public.barbers b ON b.id = a.barber_id
     LEFT JOIN public.services s ON s.id = a.service_id
     WHERE a.id = $1 AND a.barbershop_id = $2`,
    [req.params.id, barbershopId]
  );
  if (r.rows.length === 0) {
    res.status(404).json({ error: "Appointment not found" });
    return;
  }
  const row = r.rows[0];
  res.json({
    ...row,
    service_name: Array.isArray(row.service_names) && row.service_names.length ? row.service_names[0] : row.service_name,
  });
});

appointmentsRouter.patch("/:id", async (req: Request, res: Response): Promise<void> => {
  const barbershopId = getBarbershopId(req);
  const parsed = updateBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  const existing = await pool.query(
    `SELECT a.*, a.scheduled_date::text AS scheduled_date_text,
            (SELECT COALESCE(array_agg(aps.service_id ORDER BY aps.position), ARRAY[]::uuid[])
               FROM public.appointment_services aps WHERE aps.appointment_id = a.id) AS current_service_ids
     FROM public.appointments a WHERE a.id = $1 AND a.barbershop_id = $2`,
    [req.params.id, barbershopId]
  );
  if (existing.rows.length === 0) {
    res.status(404).json({ error: "Appointment not found" });
    return;
  }
  const row = existing.rows[0];
  let durationMinutes = Number(row.duration_minutes);
  let pendingServices: {
    snapshots: { service_id: string; name: string; price: number; duration_minutes: number }[];
    totalPrice: number;
    totalDuration: number;
    commissionAmount: number;
  } | null = null;
  if (parsed.data.service_ids?.length) {
    // Serviços e comissão do barbeiro são independentes: 1 ida ao banco em vez de 2 sequenciais.
    const [serviceRows, barberRowForServices] = await Promise.all([
      pool.query(
        "SELECT id, name, price, duration_minutes FROM public.services WHERE id = ANY($1::uuid[]) AND barbershop_id = $2",
        [parsed.data.service_ids, barbershopId]
      ),
      pool.query(
        "SELECT commission_percentage FROM public.barbers WHERE id = $1 AND barbershop_id = $2",
        [row.barber_id, barbershopId]
      ),
    ]);
    type ServiceRowP = { id: string; name: string; price: unknown; duration_minutes: unknown };
    const byId = new Map<string, ServiceRowP>(serviceRows.rows.map((r: ServiceRowP) => [r.id, r]));
    const missing = parsed.data.service_ids.filter((id: string) => !byId.has(id));
    if (missing.length) {
      res.status(404).json({ error: "Service(s) not found", ids: missing });
      return;
    }
    let totalPrice = 0;
    let totalDuration = 0;
    const snapshots: { service_id: string; name: string; price: number; duration_minutes: number }[] = [];
    for (const sid of parsed.data.service_ids) {
      const r2 = byId.get(sid)!;
      const price = Number(r2.price);
      const dur = Number(r2.duration_minutes);
      totalPrice += price;
      totalDuration += dur;
      snapshots.push({ service_id: r2.id, name: r2.name ?? "", price, duration_minutes: dur });
    }
    const barberRow = barberRowForServices;
    const pct = barberRow.rows[0] ? Number(barberRow.rows[0].commission_percentage) || 0 : 0;
    const commissionAmount = totalPrice * (pct / 100);
    durationMinutes = totalDuration;
    // Aplicado mais abaixo, na MESMA transação (e sob o lock do barbeiro/dia) da atualização principal.
    pendingServices = { snapshots, totalPrice, totalDuration, commissionAmount };
  }
  const updates: string[] = [];
  const values: unknown[] = [];
  let i = 1;
  if (parsed.data.status !== undefined) {
    updates.push(`status = $${i++}`);
    values.push(parsed.data.status);
  }
  if (parsed.data.scheduled_date !== undefined) {
    updates.push(`scheduled_date = $${i++}::date`);
    values.push(parsed.data.scheduled_date);
  }
  if (parsed.data.scheduled_time !== undefined) {
    const t = parsed.data.scheduled_time.replace(/^(\d{2}):(\d{2})(:\d{2})?$/, "$1:$2");
    updates.push(`scheduled_time = $${i++}::time`);
    values.push(t);
  }
  if (parsed.data.notes !== undefined) {
    updates.push(`notes = $${i++}`);
    values.push(parsed.data.notes);
  }
  if (parsed.data.price !== undefined && !parsed.data.service_ids?.length) {
    const price = Number(parsed.data.price);
    const barberRow = await pool.query(
      "SELECT commission_percentage FROM public.barbers WHERE id = $1 AND barbershop_id = $2",
      [row.barber_id, barbershopId]
    );
    const pct = barberRow.rows[0] ? Number(barberRow.rows[0].commission_percentage) || 0 : 0;
    const commissionAmount = (price * pct) / 100;
    updates.push(`price = $${i++}::numeric`, `commission_amount = $${i++}::numeric`);
    values.push(price, commissionAmount);
  }
  if (parsed.data.status === "completed") {
    let completedTimeVal: string | null = null;
    if (parsed.data.completed_time != null && /^\d{2}:\d{2}(:\d{2})?$/.test(parsed.data.completed_time)) {
      completedTimeVal = parsed.data.completed_time.replace(/^(\d{2}):(\d{2})(:\d{2})?$/, "$1:$2");
    }
    if (completedTimeVal == null) {
      const tzRow = await pool.query<{ timezone: string }>(
        "SELECT COALESCE(ais.timezone, 'America/Sao_Paulo') AS timezone FROM public.barbershop_ai_settings ais WHERE ais.barbershop_id = $1",
        [barbershopId]
      );
      const tz = tzRow.rows[0]?.timezone ?? "America/Sao_Paulo";
      const nowInTz = new Date(new Date().toLocaleString("en-US", { timeZone: tz }));
      completedTimeVal = `${String(nowInTz.getHours()).padStart(2, "0")}:${String(nowInTz.getMinutes()).padStart(2, "0")}`;
    }
    updates.push(`completed_time = $${i++}::time`, `completed_at = now()`);
    values.push(completedTimeVal);
  }
  if (parsed.data.completed_time !== undefined && parsed.data.status !== "completed") {
    if (/^\d{2}:\d{2}(:\d{2})?$/.test(parsed.data.completed_time)) {
      const t = parsed.data.completed_time.replace(/^(\d{2}):(\d{2})(:\d{2})?$/, "$1:$2");
      updates.push(`completed_time = $${i++}::time`);
      values.push(t);
    }
  }
  // Tudo que escreve (serviços + campos) roda numa transação só. Se a alteração pode ocupar horário
  // (mudou data/hora, mudou a duração via serviços, ou reativou um cancelado/no_show), toma o MESMO lock por
  // barbeiro/dia do POST e do link público e confere conflito já dentro do lock: sem janela de corrida.
  const FREE_STATUSES = ["cancelled", "no_show"];
  const reactivates =
    parsed.data.status !== undefined && !FREE_STATUSES.includes(parsed.data.status) && FREE_STATUSES.includes(String(row.status));
  const resultingStatus = parsed.data.status ?? String(row.status);
  // O formulário de edição reenvia data/hora/status mesmo sem alterar. Comparar com o valor gravado evita tomar o
  // lock do barbeiro/dia (e esperar quem estiver agendando) quando o horário ocupado não muda de fato.
  const prevDate = String(row.scheduled_date_text);
  const prevTime = hhmm(row.scheduled_time);
  const nextDate = parsed.data.scheduled_date ?? prevDate;
  const nextTime = parsed.data.scheduled_time !== undefined ? hhmm(parsed.data.scheduled_time) : prevTime;
  const dateChanged = nextDate !== prevDate;
  const timeChanged = nextTime !== prevTime;
  const statusChanged = parsed.data.status !== undefined && parsed.data.status !== String(row.status);
  const currentServiceIds: string[] = Array.isArray(row.current_service_ids) && row.current_service_ids.length > 0
    ? row.current_service_ids.map(String)
    : (row.service_id ? [String(row.service_id)] : []);
  const servicesChanged =
    pendingServices !== null &&
    (parsed.data.service_ids!.length !== currentServiceIds.length ||
      parsed.data.service_ids!.some((id: string, idx: number) => id !== currentServiceIds[idx]));
  const durationChanged = pendingServices !== null && pendingServices.totalDuration !== Number(row.duration_minutes);
  const needsLock =
    !FREE_STATUSES.includes(resultingStatus) && (dateChanged || timeChanged || durationChanged || reactivates);
  if (updates.length > 0 || pendingServices) {
    values.push(req.params.id, barbershopId);
    const idPos = i;
    const tx = await pool.connect();
    let committed = false;
    try {
      await tx.query("BEGIN");
      if (needsLock) {
        const targetDate = String(parsed.data.scheduled_date ?? row.scheduled_date_text);
        await lockBarberDay(tx, row.barber_id, targetDate);
        // Relê sob lock: horário/duração/status podem ter mudado desde a leitura inicial.
        const fresh = await tx.query(
          "SELECT scheduled_time, duration_minutes FROM public.appointments WHERE id = $1 AND barbershop_id = $2 FOR UPDATE",
          [req.params.id, barbershopId]
        );
        if (fresh.rows.length === 0) {
          await tx.query("ROLLBACK");
          committed = true;
          res.status(404).json({ error: "Appointment not found" });
          return;
        }
        const effDuration = pendingServices ? pendingServices.totalDuration : Number(fresh.rows[0].duration_minutes);
        const effTime = (parsed.data.scheduled_time ?? String(fresh.rows[0].scheduled_time).slice(0, 5)).replace(
          /^(\d{2}):(\d{2})(:\d{2})?$/,
          "$1:$2"
        );
        // Só revalida funcionamento quando o horário realmente muda (data/hora/duração) ou um cancelado é
        // reativado. O formulário de edição reenvia data/hora mesmo sem alterar; assim editar observações,
        // status ou preço de um agendamento antigo continua funcionando.
        const prevDate = String(row.scheduled_date_text);
        const prevTime = String(row.scheduled_time).slice(0, 5);
        const slotChanged =
          targetDate !== prevDate ||
          effTime !== prevTime ||
          (pendingServices !== null && pendingServices.totalDuration !== Number(row.duration_minutes));
        if (slotChanged || reactivates) {
          const hoursCheck = await assertBarbershopOpenForSlot(
            barbershopId,
            { date: targetDate, time: effTime, durationMinutes: effDuration },
            tx
          );
          if (!hoursCheck.ok) {
            await tx.query("ROLLBACK");
            committed = true;
            res.status(400).json({ error: hoursCheck.message, code: hoursCheck.code });
            return;
          }
        }
        const conflict = await checkSlotConflict(
          barbershopId,
          row.barber_id,
          targetDate,
          effTime,
          effDuration,
          req.params.id,
          tx
        );
        if (conflict) {
          await tx.query("ROLLBACK");
          committed = true;
          res.status(409).json({ error: "Horário já ocupado para este barbeiro" });
          return;
        }
      }
      if (pendingServices) {
        await tx.query("DELETE FROM public.appointment_services WHERE appointment_id = $1", [req.params.id]);
        await insertAppointmentServices(tx, req.params.id, pendingServices.snapshots);
        await tx.query(
          `UPDATE public.appointments SET service_id = $1, duration_minutes = $2, price = $3, commission_amount = $4, updated_at = now() WHERE id = $5 AND barbershop_id = $6`,
          [
            parsed.data.service_ids![0],
            pendingServices.totalDuration,
            pendingServices.totalPrice,
            pendingServices.commissionAmount,
            req.params.id,
            barbershopId,
          ]
        );
      }
      if (updates.length > 0) {
        await tx.query(
          `UPDATE public.appointments SET ${updates.join(", ")}, updated_at = now() WHERE id = $${idPos} AND barbershop_id = $${idPos + 1}`,
          values
        );
      }
      await tx.query("COMMIT");
      committed = true;
    } catch (e) {
      if (!committed) await tx.query("ROLLBACK").catch(() => undefined);
      committed = true;
      if (isLockTimeout(e)) {
        res.status(409).json({ error: LOCK_BUSY_MESSAGE });
        return;
      }
      throw e;
    } finally {
      tx.release();
    }
  }
  // Antes: qualquer PATCH que trouxesse data/hora (o formulário sempre traz) cancelava e recriava os lembretes,
  // mesmo sem mudança. Agora só mexe nos lembretes se data/hora/serviços mudaram de fato, ou se o status MUDOU
  // para cancelado/falta/concluído (aí os lembretes pendentes são cancelados).
  const REMINDER_OFF_STATUSES = ["cancelled", "no_show", "completed"];
  const shouldCancelReminders =
    parsed.data.status !== undefined && statusChanged && REMINDER_OFF_STATUSES.includes(parsed.data.status);
  const shouldRescheduleReminders =
    (dateChanged || timeChanged || servicesChanged) &&
    !shouldCancelReminders &&
    !REMINDER_OFF_STATUSES.includes(resultingStatus);
  if (shouldCancelReminders || shouldRescheduleReminders) {
    await cancelReminderForAppointment(req.params.id);
  }
  if (shouldRescheduleReminders) {
    const reminderRow = await pool.query<{
      client_phone: string;
      client_name: string | null;
      barber_name: string;
      slug: string | null;
      timezone: string;
      public_token: string;
      scheduled_date: string;
      scheduled_time: string;
      service_names: string[];
    }>(
      `SELECT c.phone AS client_phone, c.name AS client_name, b.name AS barber_name, bs.slug,
              COALESCE(ais.timezone, 'America/Sao_Paulo') AS timezone, a.public_token,
              a.scheduled_date::text AS scheduled_date, to_char(a.scheduled_time, 'HH24:MI') AS scheduled_time,
              COALESCE(
                (SELECT array_agg(COALESCE(aps.service_name, s.name) ORDER BY aps.position)
                 FROM public.appointment_services aps
                 LEFT JOIN public.services s ON s.id = aps.service_id
                 WHERE aps.appointment_id = a.id),
                ARRAY[]::text[]
              ) AS service_names
       FROM public.appointments a
       JOIN public.clients c ON c.id = a.client_id
       JOIN public.barbers b ON b.id = a.barber_id
       JOIN public.barbershops bs ON bs.id = a.barbershop_id
       LEFT JOIN public.barbershop_ai_settings ais ON ais.barbershop_id = a.barbershop_id
       WHERE a.id = $1 AND a.barbershop_id = $2`,
      [req.params.id, barbershopId]
    );
    const rr = reminderRow.rows[0];
    if (rr?.public_token && await barbershopHasAutomation(barbershopId)) {
      await scheduleReminderForAppointment({
        barbershopId,
        appointmentId: req.params.id,
        publicToken: rr.public_token,
        clientPhone: rr.client_phone,
        clientName: rr.client_name,
        barberName: rr.barber_name,
        serviceNames: rr.service_names,
        scheduledDate: rr.scheduled_date,
        scheduledTime: rr.scheduled_time,
        slug: rr.slug,
        timezone: rr.timezone,
      });
      await scheduleReminder2hForAppointment({
        barbershopId,
        appointmentId: req.params.id,
        publicToken: rr.public_token,
        clientPhone: rr.client_phone,
        clientName: rr.client_name,
        barberName: rr.barber_name,
        serviceNames: rr.service_names,
        scheduledDate: rr.scheduled_date,
        scheduledTime: rr.scheduled_time,
        slug: rr.slug,
        timezone: rr.timezone,
      });
    }
  }
  const r = await pool.query(
    `SELECT a.*,
            (SELECT COALESCE(array_agg(aps.service_id ORDER BY aps.position), ARRAY[]::uuid[]) FROM public.appointment_services aps WHERE aps.appointment_id = a.id) AS service_ids,
            (SELECT COALESCE(array_agg(COALESCE(aps.service_name, s2.name) ORDER BY aps.position), ARRAY[]::text[]) FROM public.appointment_services aps LEFT JOIN public.services s2 ON s2.id = aps.service_id WHERE aps.appointment_id = a.id) AS service_names
     FROM public.appointments a WHERE a.id = $1 AND a.barbershop_id = $2`,
    [req.params.id, barbershopId]
  );
  const out = r.rows[0];
  if (out && Array.isArray(out.service_names) && out.service_names.length) {
    out.service_name = out.service_names[0];
  }
  delete existing.rows[0].current_service_ids;
  if (out) delete out.current_service_ids;

  // Memory hooks for high-signal events: completed and no_show
  // Fire-and-forget — never block the response
  if (parsed.data.status === "completed" || parsed.data.status === "no_show") {
    updateClientMemoryFromAppointmentEvent({
      eventType: parsed.data.status === "completed" ? "appointment_completed" : "appointment_no_show",
      barbershopId,
      clientId: row.client_id,
      barberId: row.barber_id,
      serviceNames: Array.isArray(out?.service_names) ? out.service_names.filter(Boolean) : [],
      // Pass scheduled_time for time-range inference (used on completed only)
      date: parsed.data.status === "completed"
        ? String(out?.scheduled_time ?? row.scheduled_time ?? "").slice(0, 5)
        : undefined,
    }).catch((err: unknown) => {
      console.warn("[appointments] memory hook failed:", err instanceof Error ? err.message : err);
    });
  }

  let waitlistCandidate: unknown = null;
  if (parsed.data.status === "cancelled") {
    const recorded = await recordAgendaChangeFromAppointment({
      barbershopId,
      appointmentId: req.params.id,
      type: "cancelled",
      actor: "owner",
    });
    waitlistCandidate = recorded.waitlistCandidate;
  } else if (parsed.data.status === "confirmed") {
    void recordAgendaChangeFromAppointment({
      barbershopId,
      appointmentId: req.params.id,
      type: "confirmed",
      actor: "owner",
    });
  } else if (parsed.data.status === "no_show") {
    void recordAgendaChangeFromAppointment({
      barbershopId,
      appointmentId: req.params.id,
      type: "no_show",
      actor: "owner",
    });
  } else if (parsed.data.scheduled_date !== undefined || parsed.data.scheduled_time !== undefined) {
    void recordAgendaChangeFromAppointment({
      barbershopId,
      appointmentId: req.params.id,
      type: "rescheduled",
      actor: "owner",
    });
  }
  if (waitlistCandidate && out) {
    out.waitlist_candidate = waitlistCandidate;
  }
  res.json(out ?? existing.rows[0]);
});

appointmentsRouter.delete("/:id", async (req: Request, res: Response): Promise<void> => {
  const barbershopId = getBarbershopId(req);
  const r = await pool.query(
    "UPDATE public.appointments SET status = 'cancelled', updated_at = now() WHERE id = $1 AND barbershop_id = $2 RETURNING id",
    [req.params.id, barbershopId]
  );
  if (r.rows.length === 0) {
    res.status(404).json({ error: "Appointment not found" });
    return;
  }
  await cancelReminderForAppointment(req.params.id);
  const recorded = await recordAgendaChangeFromAppointment({
    barbershopId,
    appointmentId: req.params.id,
    type: "cancelled",
    actor: "owner",
  });
  res.json({ id: r.rows[0].id, status: "cancelled", waitlist_candidate: recorded.waitlistCandidate });
});

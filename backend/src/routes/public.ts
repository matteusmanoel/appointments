import { Router, Request, Response } from "express";
import { readStoredClientPhoto, verifyClientPhotoSignature } from "../clients/client-photo-storage.js";
import { z } from "zod";
import { pool } from "../db.js";
import { validateSlotForPublicReschedule } from "../ai/tools.js";
import { isLockTimeout, LOCK_BUSY_MESSAGE, lockBarberDay } from "../lib/booking-lock.js";
import {
  barbershopHasAutomation,
  cancelReminderForAppointment,
  scheduleReminder2hForAppointment,
  scheduleReminderForAppointment,
} from "../outbound/scheduled-messages.js";
import { recordAgendaChangeFromAppointment } from "../agenda/record-agenda-change.js";
import { clientIp, envInt, rateLimitMiddleware } from "../lib/rate-limit.js";
import { parsePublicPhone } from "../lib/phone-validate.js";
import { manageChangeBlock } from "../lib/manage-window.js";

async function getBarbershopIdBySlug(slug: string): Promise<string | null> {
  const r = await pool.query(
    "SELECT id FROM public.barbershops WHERE slug = $1",
    [slug]
  );
  return r.rows[0]?.id ?? null;
}

export const publicRouter = Router();

// Token malformado nunca chega ao banco (antes: erro 22P02 não tratado → requisição pendurada).
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
publicRouter.param("token", (_req, res, next, value) => {
  if (!UUID_RE.test(String(value))) {
    res.status(404).json({ error: "Agendamento não encontrado ou já cancelado" });
    return;
  }
  next();
});

/**
 * GET /api/public/client-photos/:shop/:client/:sig — serve a foto de perfil copiada do WhatsApp para o S3 privado.
 * Sem JWT (é usada em <img src>); protegida pela assinatura HMAC gerada no sync.
 */
publicRouter.get(
  "/client-photos/:shop/:client/:sig",
  async (req: Request, res: Response): Promise<void> => {
    const shop = String(req.params.shop ?? "");
    const client = String(req.params.client ?? "");
    const sig = String(req.params.sig ?? "");
    if (!verifyClientPhotoSignature(shop, client, sig)) {
      res.status(404).json({ error: "Foto não encontrada" });
      return;
    }
    try {
      const obj = await readStoredClientPhoto(shop, client);
      if (!obj) {
        res.status(404).json({ error: "Foto não encontrada" });
        return;
      }
      res.setHeader("Content-Type", obj.contentType ?? "image/jpeg");
      res.setHeader("Cache-Control", "public, max-age=86400");
      res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.send(obj.body);
    } catch (e) {
      console.warn("[client-photo] serve failed:", e instanceof Error ? e.message : e);
      res.status(502).json({ error: "Não foi possível carregar a foto" });
    }
  },
);

// Rate limit dos endpoints públicos (sem serviço pago; ver lib/rate-limit.ts). Limites ajustáveis por env.
const sec = (name: string, defSec: number) => envInt(name, defSec) * 1000;

/** Agendar: por IP e por telefone (+ barbearia). */
const bookingRateLimit = rateLimitMiddleware((req) => {
  const specs = [
    {
      bucket: `pub:book:ip:${clientIp(req)}`,
      max: envInt("PUBLIC_BOOKING_IP_MAX", 20),
      windowMs: sec("PUBLIC_BOOKING_IP_WINDOW_SEC", 600),
    },
  ];
  const phone = parsePublicPhone((req.body as { client_phone?: unknown } | undefined)?.client_phone);
  if (phone.ok) {
    specs.push({
      bucket: `pub:book:phone:${String(req.params.slug).toLowerCase()}:${phone.bucketKey}`,
      max: envInt("PUBLIC_BOOKING_PHONE_MAX", 5),
      windowMs: sec("PUBLIC_BOOKING_PHONE_WINDOW_SEC", 3600),
    });
  }
  return specs;
});

/** Cancelar/reagendar (e consultar) por token: por IP, por token e pelo telefone do cliente dono do agendamento. */
const manageRateLimit = rateLimitMiddleware(async (req) => {
  const token = String(req.params.token ?? "");
  const isView = req.method === "GET";
  const specs = [
    {
      bucket: `pub:manage:ip:${clientIp(req)}`,
      max: envInt(isView ? "PUBLIC_VIEW_IP_MAX" : "PUBLIC_MANAGE_IP_MAX", isView ? 60 : 30),
      windowMs: sec("PUBLIC_MANAGE_IP_WINDOW_SEC", 600),
    },
  ];
  if (!isView) {
    specs.push({
      bucket: `pub:manage:token:${token}`,
      max: envInt("PUBLIC_MANAGE_TOKEN_MAX", 10),
      windowMs: sec("PUBLIC_MANAGE_TOKEN_WINDOW_SEC", 600),
    });
    const r = await pool.query<{ phone: string; barbershop_id: string }>(
      `SELECT c.phone, a.barbershop_id FROM public.appointments a JOIN public.clients c ON c.id = a.client_id WHERE a.public_token = $1`,
      [token]
    );
    const rawPhone = r.rows[0]?.phone;
    if (rawPhone) {
      const p = parsePublicPhone(rawPhone);
      specs.push({
        bucket: `pub:manage:phone:${r.rows[0].barbershop_id}:${p.ok ? p.bucketKey : `raw:${rawPhone.replace(/\D/g, "")}`}`,
        max: envInt("PUBLIC_MANAGE_PHONE_MAX", 10),
        windowMs: sec("PUBLIC_MANAGE_PHONE_WINDOW_SEC", 3600),
      });
    }
  }
  return specs;
});

const rescheduleBody = z.object({
  scheduled_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  scheduled_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
  barber_id: z.string().uuid().optional(),
});

async function getAppointmentByToken(token: string): Promise<{
  id: string;
  barbershop_id: string;
  barber_id: string;
  scheduled_date: string;
  scheduled_time: string;
  duration_minutes: number;
  status: string;
  barbershop_name: string;
  slug: string | null;
  service_names: string;
  created_at: string;
} | null> {
  const r = await pool.query<{
    id: string;
    barbershop_id: string;
    barber_id: string;
    scheduled_date: string;
    scheduled_time: string;
    duration_minutes: number;
    status: string;
    barbershop_name: string;
    slug: string | null;
    service_names: string;
    created_at: Date | string;
  }>(
    `SELECT a.id, a.barbershop_id, a.barber_id, a.scheduled_date::text, a.scheduled_time::text, a.duration_minutes, a.status,
            bs.name AS barbershop_name, bs.slug, a.created_at,
            (SELECT string_agg(aps.service_name, ', ' ORDER BY aps.position) FROM public.appointment_services aps WHERE aps.appointment_id = a.id) AS service_names
     FROM public.appointments a
     JOIN public.barbershops bs ON bs.id = a.barbershop_id
     WHERE a.public_token = $1 AND a.status NOT IN ('cancelled')`,
    [token]
  );
  const row = r.rows[0];
  if (!row) return null;
  return {
    ...row,
    scheduled_date: String(row.scheduled_date),
    scheduled_time: String(row.scheduled_time).slice(0, 5),
    service_names: row.service_names ?? "",
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

function blockPublicChange(startUtc: Date, createdAtIso: string): "past" | "cutoff" | null {
  const createdAtMs = Date.parse(createdAtIso);
  return manageChangeBlock({
    startMs: startUtc.getTime(),
    createdAtMs: Number.isFinite(createdAtMs) ? createdAtMs : null,
    nowMs: Date.now(),
  });
}

publicRouter.get("/appointments/:token", manageRateLimit, async (req: Request, res: Response): Promise<void> => {
  const appointment = await getAppointmentByToken(req.params.token);
  if (!appointment) {
    res.status(404).json({ error: "Agendamento não encontrado ou já cancelado" });
    return;
  }
  res.json(appointment);
});

async function getAppointmentStartUtc(appointmentId: string): Promise<Date | null> {
  const r = await pool.query<{ start_utc: Date }>(
    `SELECT ((a.scheduled_date::date + a.scheduled_time::time) AT TIME ZONE COALESCE(ais.timezone, 'America/Sao_Paulo'))::timestamptz AS start_utc
     FROM public.appointments a
     LEFT JOIN public.barbershop_ai_settings ais ON ais.barbershop_id = a.barbershop_id
     WHERE a.id = $1`,
    [appointmentId]
  );
  return r.rows[0]?.start_utc ?? null;
}

publicRouter.post("/appointments/:token/cancel", manageRateLimit, async (req: Request, res: Response): Promise<void> => {
  const appointment = await getAppointmentByToken(req.params.token);
  if (!appointment) {
    res.status(404).json({ error: "Agendamento não encontrado ou já cancelado" });
    return;
  }
  const startUtc = await getAppointmentStartUtc(appointment.id);
  if (startUtc) {
    const block = blockPublicChange(startUtc, appointment.created_at);
    if (block === "past") {
      res.status(400).json({ error: "Não é possível cancelar agendamento que já passou" });
      return;
    }
    if (block === "cutoff") {
      res.status(400).json({ error: "Só é possível cancelar até 2 horas antes do horário" });
      return;
    }
  }
  await pool.query(
    `UPDATE public.appointments SET status = 'cancelled', updated_at = now() WHERE id = $1`,
    [appointment.id]
  );
  await cancelReminderForAppointment(appointment.id);
  void recordAgendaChangeFromAppointment({
    barbershopId: appointment.barbershop_id,
    appointmentId: appointment.id,
    type: "cancelled",
    actor: "client_link",
  });
  res.status(200).json({ ok: true, message: "Agendamento cancelado" });
});

publicRouter.post("/appointments/:token/reschedule", manageRateLimit, async (req: Request, res: Response): Promise<void> => {
  const appointment = await getAppointmentByToken(req.params.token);
  if (!appointment) {
    res.status(404).json({ error: "Agendamento não encontrado ou já cancelado" });
    return;
  }
  const startUtc = await getAppointmentStartUtc(appointment.id);
  if (startUtc) {
    const block = blockPublicChange(startUtc, appointment.created_at);
    if (block === "past") {
      res.status(400).json({ error: "Não é possível reagendar agendamento que já passou" });
      return;
    }
    if (block === "cutoff") {
      res.status(400).json({ error: "Só é possível reagendar até 2 horas antes do horário" });
      return;
    }
  }
  const parsed = rescheduleBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Dados inválidos", details: parsed.error.flatten() });
    return;
  }
  const { scheduled_date, scheduled_time, barber_id } = parsed.data;
  const timeNorm = scheduled_time.replace(/^(\d{2}):(\d{2})(:\d{2})?$/, "$1:$2");
  const barbershopId = appointment.barbershop_id;
  const barberId = barber_id ?? appointment.barber_id;
  if (!barberId) {
    res.status(400).json({ error: "Barbeiro não encontrado" });
    return;
  }
  const lockConn = await pool.connect();
  try {
    await lockConn.query("BEGIN");
    await lockBarberDay(lockConn, barberId, scheduled_date);
    const validation = await validateSlotForPublicReschedule(barbershopId, {
      date: scheduled_date,
      time: timeNorm,
      duration_minutes: appointment.duration_minutes,
      barber_id: barberId,
      excludeAppointmentId: appointment.id,
    });
    if (!validation.ok) {
      await lockConn.query("ROLLBACK");
      res.status(validation.error.includes("ocupado") ? 409 : 400).json({ error: validation.error });
      return;
    }
    await lockConn.query(
      `UPDATE public.appointments SET scheduled_date = $1::date, scheduled_time = $2::time, barber_id = $4, updated_at = now() WHERE id = $3`,
      [scheduled_date, timeNorm, appointment.id, barberId]
    );
    await lockConn.query("COMMIT");
  } catch (e) {
    await lockConn.query("ROLLBACK").catch(() => {});
    if (isLockTimeout(e)) {
      res.status(409).json({ error: LOCK_BUSY_MESSAGE });
      return;
    }
    throw e;
  } finally {
    lockConn.release();
  }
  await cancelReminderForAppointment(appointment.id);
  void recordAgendaChangeFromAppointment({
    barbershopId,
    appointmentId: appointment.id,
    type: "rescheduled",
    actor: "client_link",
  });
  const updated = await getAppointmentByToken(req.params.token);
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
        if (!row) return;
        const sr = await pool.query<{ name: string }>(
          `SELECT s.name FROM public.appointment_services aps JOIN public.services s ON s.id = aps.service_id WHERE aps.appointment_id = $1 ORDER BY aps.position`,
          [appointment.id]
        );
        const names = sr.rows.map((x) => x.name);
        await scheduleReminderForAppointment({
          barbershopId,
          appointmentId: appointment.id,
          publicToken: row.public_token,
          clientPhone: row.client_phone,
          clientName: row.client_name,
          barberName: row.barber_name,
          serviceNames: names,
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
          serviceNames: names,
          scheduledDate: scheduled_date,
          scheduledTime: timeNorm,
          slug: row.slug,
          timezone: row.timezone,
        });
      });
  }).catch(() => {});
  res.status(200).json(updated ?? { ok: true });
});

publicRouter.get("/:slug", async (req: Request, res: Response): Promise<void> => {
  const barbershopId = await getBarbershopIdBySlug(req.params.slug);
  if (!barbershopId) {
    res.status(404).json({ error: "NavalhIA não encontrada" });
    return;
  }
  const r = await pool.query(
    "SELECT name, phone, email, address, business_hours, slug FROM public.barbershops WHERE id = $1",
    [barbershopId]
  );
  res.json(r.rows[0]);
});

publicRouter.get("/:slug/services", async (req: Request, res: Response): Promise<void> => {
  const barbershopId = await getBarbershopIdBySlug(req.params.slug);
  if (!barbershopId) {
    res.status(404).json({ error: "NavalhIA não encontrada" });
    return;
  }
  const r = await pool.query(
    `SELECT id, name, description, price, duration_minutes, category
     FROM public.services WHERE barbershop_id = $1 AND is_active = true ORDER BY name`,
    [barbershopId]
  );
  res.json(r.rows);
});

publicRouter.get("/:slug/barbers", async (req: Request, res: Response): Promise<void> => {
  const barbershopId = await getBarbershopIdBySlug(req.params.slug);
  if (!barbershopId) {
    res.status(404).json({ error: "NavalhIA não encontrada" });
    return;
  }
  const r = await pool.query(
    `SELECT id, name, status, schedule, photo_url
     FROM public.barbers WHERE barbershop_id = $1 AND status IN ('active', 'break') ORDER BY name`,
    [barbershopId]
  );
  res.json(r.rows);
});

publicRouter.get("/:slug/availability", async (req: Request, res: Response): Promise<void> => {
  const barbershopId = await getBarbershopIdBySlug(req.params.slug);
  const date = req.query.date as string;
  if (!barbershopId) {
    res.status(404).json({ error: "NavalhIA não encontrada" });
    return;
  }
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    res.status(400).json({ error: "Query param date (YYYY-MM-DD) is required" });
    return;
  }
  const r = await pool.query(
    `SELECT barber_id, scheduled_time,
       CASE
         WHEN status = 'completed' AND completed_time IS NOT NULL THEN
           GREATEST(0, (EXTRACT(EPOCH FROM (completed_time - scheduled_time)) / 60)::int)
         ELSE duration_minutes
       END AS duration_minutes
     FROM public.appointments
     WHERE barbershop_id = $1 AND scheduled_date = $2::date AND status NOT IN ('cancelled', 'no_show')
     ORDER BY barber_id, scheduled_time`,
    [barbershopId, date]
  );
  res.json(r.rows);
});

const createAppointmentBody = z.object({
  service_id: z.string().uuid().optional(),
  service_ids: z.array(z.string().uuid()).min(1).optional(),
  barber_id: z.string().uuid(),
  scheduled_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  scheduled_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
  client_name: z.string().min(1),
  client_phone: z.string().superRefine((v, ctx) => {
    const p = parsePublicPhone(v);
    if (!p.ok) ctx.addIssue({ code: z.ZodIssueCode.custom, message: p.reason });
  }),
  notes: z.string().optional(),
}).refine((d) => (d.service_ids?.length ?? 0) >= 1 || !!d.service_id, { message: "service_id or service_ids required" });

publicRouter.post("/:slug/appointments", bookingRateLimit, async (req: Request, res: Response): Promise<void> => {
  const barbershopId = await getBarbershopIdBySlug(req.params.slug);
  if (!barbershopId) {
    res.status(404).json({ error: "NavalhIA não encontrada" });
    return;
  }
  const parsed = createAppointmentBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  const { barber_id, scheduled_date, scheduled_time, client_name, client_phone, notes } = parsed.data;
  const serviceIds: string[] = parsed.data.service_ids?.length ? parsed.data.service_ids : parsed.data.service_id ? [parsed.data.service_id] : [];
  if (serviceIds.length === 0) {
    res.status(400).json({ error: "service_id or service_ids (min 1) required" });
    return;
  }
  const normalizedPhone = client_phone.replace(/\D/g, "");

  const clientResult = await pool.query(
    `INSERT INTO public.clients (barbershop_id, name, phone, notes)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (barbershop_id, phone) DO UPDATE SET
       name = COALESCE(EXCLUDED.name, clients.name),
       updated_at = now()
     RETURNING id`,
    [barbershopId, client_name, normalizedPhone, notes ?? null]
  );
  const client_id = clientResult.rows[0].id;

  const serviceRows = await pool.query(
    "SELECT id, name, price, duration_minutes FROM public.services WHERE id = ANY($1::uuid[]) AND barbershop_id = $2",
    [serviceIds, barbershopId]
  );
  type ServiceRow = { id: string; name: string; price: unknown; duration_minutes: unknown };
  const byId = new Map<string, ServiceRow>(serviceRows.rows.map((r: ServiceRow) => [r.id, r]));
  if (byId.size !== serviceIds.length) {
    res.status(404).json({ error: "Serviço não encontrado" });
    return;
  }
  let totalPrice = 0;
  let totalDuration = 0;
  const snapshots: { service_id: string; name: string; price: number; duration_minutes: number }[] = [];
  for (const sid of serviceIds) {
    const r = byId.get(sid)!;
    const price = Number(r.price);
    const dur = Number(r.duration_minutes);
    totalPrice += price;
    totalDuration += dur;
    snapshots.push({ service_id: r.id, name: r.name ?? "", price, duration_minutes: dur });
  }
  const barberRow = await pool.query(
    "SELECT commission_percentage FROM public.barbers WHERE id = $1 AND barbershop_id = $2",
    [barber_id, barbershopId]
  );
  if (barberRow.rows.length === 0) {
    res.status(404).json({ error: "Barbeiro não encontrado" });
    return;
  }
  const timeNorm = scheduled_time.replace(/^(\d{2}):(\d{2})(:\d{2})?$/, "$1:$2");
  const barberPct = barberRow.rows[0]?.commission_percentage ?? 40;
  const commissionAmount = totalPrice * (barberPct / 100);
  const conn = await pool.connect();
  try {
    await conn.query("BEGIN");
    await lockBarberDay(conn, barber_id, scheduled_date);
    // Mesmas regras do reagendamento: não permite passado, fora do expediente da barbearia/barbeiro,
    // dia fechado/intervalo de indisponibilidade nem sobreposição (checado já dentro do lock).
    const validation = await validateSlotForPublicReschedule(barbershopId, {
      date: scheduled_date,
      time: timeNorm,
      duration_minutes: totalDuration,
      barber_id,
    });
    if (!validation.ok) {
      await conn.query("ROLLBACK");
      res.status(validation.error.includes("ocupado") ? 409 : 400).json({ error: validation.error });
      return;
    }
    const appResult = await conn.query(
      `INSERT INTO public.appointments (barbershop_id, client_id, barber_id, service_id, scheduled_date, scheduled_time, duration_minutes, price, commission_amount, status, notes)
       VALUES ($1, $2, $3, $4, $5::date, $6::time, $7, $8, $9, 'pending', $10)
       RETURNING id, scheduled_date, scheduled_time, status, public_token`,
      [barbershopId, client_id, barber_id, serviceIds[0], scheduled_date, timeNorm, totalDuration, totalPrice, commissionAmount, notes ?? null]
    );
    const appointment = appResult.rows[0];
    for (let pos = 0; pos < snapshots.length; pos++) {
      const s = snapshots[pos];
      await conn.query(
        `INSERT INTO public.appointment_services (appointment_id, service_id, price, duration_minutes, service_name, position)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [appointment.id, s.service_id, s.price, s.duration_minutes, s.name || null, pos]
      );
    }
    await conn.query("COMMIT");
    res.status(201).json(appointment);

    const slug = req.params.slug;
    const serviceNamesArr = snapshots.map((s) => s.name);
    const publicToken = appointment.public_token;
    barbershopHasAutomation(barbershopId).then((has) => {
      if (!has || !publicToken) return;
      return pool
        .query<{ barber_name: string; timezone: string }>(
          `SELECT b.name AS barber_name, COALESCE(ais.timezone, 'America/Sao_Paulo') AS timezone
           FROM public.barbers b
           LEFT JOIN public.barbershop_ai_settings ais ON ais.barbershop_id = b.barbershop_id
           WHERE b.id = $1 AND b.barbershop_id = $2`,
          [barber_id, barbershopId]
        )
        .then(async (r) => {
          const row = r.rows[0];
          if (!row) return;
          await scheduleReminderForAppointment({
            barbershopId,
            appointmentId: appointment.id,
            publicToken,
            clientPhone: normalizedPhone,
            clientName: client_name || null,
            barberName: row.barber_name,
            serviceNames: serviceNamesArr,
            scheduledDate: scheduled_date,
            scheduledTime: timeNorm,
            slug,
            timezone: row.timezone,
          });
          await scheduleReminder2hForAppointment({
            barbershopId,
            appointmentId: appointment.id,
            publicToken,
            clientPhone: normalizedPhone,
            clientName: client_name || null,
            barberName: row.barber_name,
            serviceNames: serviceNamesArr,
            scheduledDate: scheduled_date,
            scheduledTime: timeNorm,
            slug,
            timezone: row.timezone,
          });
        });
    }).catch(() => {});
  } catch (e) {
    await conn.query("ROLLBACK").catch(() => undefined);
    if (isLockTimeout(e)) {
      res.status(409).json({ error: LOCK_BUSY_MESSAGE });
      return;
    }
    throw e;
  } finally {
    conn.release();
  }
});

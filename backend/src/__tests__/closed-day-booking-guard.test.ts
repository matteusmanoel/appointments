import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { app } from "../app.js";
import { pool } from "../db.js";
import { config } from "../config.js";
import { createPublicRoutesFixtures, deletePublicRoutesFixtures, type PublicRoutesFixture } from "./helpers/public-routes.js";
import { createAppointment, rescheduleAppointmentByAgent } from "../ai/tools.js";
import { checkBusinessHoursForSlot, weekdayIndexOfIsoDate } from "../lib/business-hours-guard.js";

const WEEK = {
  monday: { start: "09:00", end: "18:00" },
  tuesday: { start: "09:00", end: "18:00" },
  wednesday: { start: "09:00", end: "18:00" },
  thursday: { start: "09:00", end: "18:00" },
  friday: { start: "09:00", end: "18:00" },
  saturday: { start: "09:00", end: "18:00" },
  sunday: null,
};

describe("checkBusinessHoursForSlot (puro)", () => {
  it("domingo fechado (null) → CLOSED_DAY com mensagem clara", () => {
    // 2026-12-20 é domingo
    expect(weekdayIndexOfIsoDate("2026-12-20")).toBe(0);
    const r = checkBusinessHoursForSlot({ businessHours: WEEK, date: "2026-12-20", time: "10:00", durationMinutes: 30 });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe("CLOSED_DAY");
      expect(r.message).toMatch(/fechada neste dia \(domingo\)/);
    }
  });

  it("dia ausente, closed:true, enabled:false ou sem horário válido → fechado", () => {
    const base = { ...WEEK } as Record<string, unknown>;
    delete base.monday;
    expect(checkBusinessHoursForSlot({ businessHours: base, date: "2026-12-21", time: "10:00", durationMinutes: 30 }).ok).toBe(false);
    expect(checkBusinessHoursForSlot({ businessHours: { ...WEEK, monday: { closed: true } }, date: "2026-12-21", time: "10:00", durationMinutes: 30 }).ok).toBe(false);
    expect(checkBusinessHoursForSlot({ businessHours: { ...WEEK, monday: { enabled: false, start: "09:00", end: "18:00" } }, date: "2026-12-21", time: "10:00", durationMinutes: 30 }).ok).toBe(false);
    expect(checkBusinessHoursForSlot({ businessHours: { ...WEEK, monday: { start: "", end: "" } }, date: "2026-12-21", time: "10:00", durationMinutes: 30 }).ok).toBe(false);
  });

  it("aceita formatos alternativos de chave/horário (mon, 1, open/close)", () => {
    expect(checkBusinessHoursForSlot({ businessHours: { mon: { open: "09:00", close: "18:00" } }, date: "2026-12-21", time: "10:00", durationMinutes: 30 }).ok).toBe(true);
    expect(checkBusinessHoursForSlot({ businessHours: { "1": { start: "09:00", end: "18:00" } }, date: "2026-12-21", time: "10:00", durationMinutes: 30 }).ok).toBe(true);
    expect(checkBusinessHoursForSlot({ businessHours: JSON.stringify(WEEK), date: "2026-12-21", time: "10:00", durationMinutes: 30 }).ok).toBe(true);
  });

  it("fora do expediente (início antes de abrir ou fim depois de fechar) → OUT_OF_HOURS", () => {
    const early = checkBusinessHoursForSlot({ businessHours: WEEK, date: "2026-12-21", time: "08:30", durationMinutes: 30 });
    expect(early.ok).toBe(false);
    if (!early.ok) expect(early.message).toBe("Horário fora do funcionamento da barbearia (09:00 às 18:00).");
    // 17:45 + 30 min = 18:15 > 18:00
    const late = checkBusinessHoursForSlot({ businessHours: WEEK, date: "2026-12-21", time: "17:45", durationMinutes: 30 });
    expect(late.ok).toBe(false);
    if (!late.ok) expect(late.code).toBe("OUT_OF_HOURS");
    // termina exatamente às 18:00 → permitido
    expect(checkBusinessHoursForSlot({ businessHours: WEEK, date: "2026-12-21", time: "17:30", durationMinutes: 30 }).ok).toBe(true);
  });

  it("dia aberto dentro do expediente → permite", () => {
    expect(checkBusinessHoursForSlot({ businessHours: WEEK, date: "2026-12-21", time: "10:00", durationMinutes: 30 }).ok).toBe(true);
  });

  it("intervalo de indisponibilidade (almoço) → bloqueia", () => {
    const bh = { ...WEEK, monday: { start: "09:00", end: "18:00", unavailability_intervals: [{ start: "12:00", end: "13:00" }] } };
    const r = checkBusinessHoursForSlot({ businessHours: bh, date: "2026-12-21", time: "12:30", durationMinutes: 30 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("UNAVAILABLE_INTERVAL");
  });

  it("business_hours ausente/vazio/sem dias → não bloqueia (barbearia não configurada)", () => {
    for (const bh of [null, undefined, {}, "lixo", []]) {
      expect(checkBusinessHoursForSlot({ businessHours: bh, date: "2026-12-20", time: "10:00", durationMinutes: 30 }).ok).toBe(true);
    }
  });

  it("exceções por data: feriado fechado bloqueia; open_partial abre domingo e limita horário", () => {
    const holiday = checkBusinessHoursForSlot({ businessHours: WEEK, closure: { status: "closed", start_time: null, end_time: null }, date: "2026-12-25", time: "10:00", durationMinutes: 30 });
    expect(holiday.ok).toBe(false);
    if (!holiday.ok) expect(holiday.message).toMatch(/fechada nesta data/);
    const partial = { status: "open_partial", start_time: "10:00:00", end_time: "14:00:00" };
    expect(checkBusinessHoursForSlot({ businessHours: WEEK, closure: partial, date: "2026-12-20", time: "11:00", durationMinutes: 30 }).ok).toBe(true);
    expect(checkBusinessHoursForSlot({ businessHours: WEEK, closure: partial, date: "2026-12-20", time: "15:00", durationMinutes: 30 }).ok).toBe(false);
  });

  it("fuso: o dia da semana vem da data de calendário, não do UTC/relógio do servidor", () => {
    const original = process.env.TZ;
    try {
      // 2026-12-21 00:30 em São Paulo = 03:30 UTC; 2026-12-20 22:00 em São Paulo = 2026-12-21 01:00 UTC.
      // Em ambos os casos vale o dia local informado em scheduled_date.
      process.env.TZ = "UTC";
      expect(weekdayIndexOfIsoDate("2026-12-21")).toBe(1);
      expect(checkBusinessHoursForSlot({ businessHours: WEEK, date: "2026-12-21", time: "00:30", durationMinutes: 30 }).ok).toBe(false); // segunda 00:30, antes de abrir
      process.env.TZ = "Pacific/Kiritimati"; // UTC+14
      expect(weekdayIndexOfIsoDate("2026-12-20")).toBe(0);
      expect(checkBusinessHoursForSlot({ businessHours: WEEK, date: "2026-12-20", time: "22:00", durationMinutes: 30 }).ok).toBe(false);
      process.env.TZ = "America/Sao_Paulo";
      expect(weekdayIndexOfIsoDate("2026-12-21")).toBe(1);
      expect(checkBusinessHoursForSlot({ businessHours: WEEK, date: "2026-12-21", time: "09:00", durationMinutes: 30 }).ok).toBe(true);
    } finally {
      if (original === undefined) delete process.env.TZ;
      else process.env.TZ = original;
    }
  });
});

describe("Bloqueio de agendamento em dia fechado (rotas + agente)", () => {
  let fx: PublicRoutesFixture | null = null;
  let slug = "";
  let token = "";
  let toolsKey = "";
  let clientId = "";
  let serviceId = "";
  let sunday = "";
  let weekday = "";
  let holiday = "";
  let clientPhone = "";
  let ipSeq = 0;
  const ip = () => `10.77.${Math.floor(ipSeq / 250)}.${(ipSeq++ % 250) + 1}`;

  const nextDow = async (dow: number, from = 2) =>
    (
      await pool.query<{ d: string }>(
        `SELECT d::date::text AS d FROM generate_series(CURRENT_DATE + $2::int, CURRENT_DATE + $2::int + 7, '1 day') d WHERE extract(dow from d) = $1 ORDER BY d LIMIT 1`,
        [dow, from],
      )
    ).rows[0].d;

  beforeAll(async () => {
    try {
      await pool.query("SELECT 1");
    } catch {
      return;
    }
    fx = await createPublicRoutesFixtures({ appointmentOffsetDays: 1, appointmentTime: "14:00" });
    slug = (await pool.query<{ slug: string }>("SELECT slug FROM public.barbershops WHERE id = $1", [fx.barbershopId])).rows[0].slug;
    const c = (await pool.query<{ id: string; phone: string }>("SELECT id, phone FROM public.clients WHERE barbershop_id = $1 ORDER BY phone DESC LIMIT 1", [fx.barbershopId])).rows[0];
    clientId = c.id;
    clientPhone = c.phone;
    serviceId = (await pool.query<{ id: string }>("SELECT id FROM public.services WHERE barbershop_id = $1 LIMIT 1", [fx.barbershopId])).rows[0].id;
    sunday = await nextDow(0);
    weekday = await nextDow(3);
    holiday = await nextDow(4);
    await pool.query(
      `INSERT INTO public.barbershop_closures (barbershop_id, closure_date, status, reason) VALUES ($1, $2::date, 'closed', 'feriado teste')
       ON CONFLICT (barbershop_id, closure_date) DO UPDATE SET status = 'closed'`,
      [fx.barbershopId, holiday],
    );
    token = jwt.sign(
      { profileId: "00000000-0000-0000-0000-000000000001", barbershopId: fx.barbershopId, role: "manager", email: "t@test.com" },
      config.jwtSecret ?? "test-secret",
    );
    toolsKey = `bfk_legacy-${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;
    const hash = await bcrypt.hash(toolsKey, 4);
    await pool
      .query("INSERT INTO public.barbershop_api_keys (barbershop_id, key_hash, name) VALUES ($1, $2, 'teste closed')", [fx.barbershopId, hash])
      .catch(() => pool.query("INSERT INTO public.barbershop_api_keys (barbershop_id, key_hash) VALUES ($1, $2)", [fx!.barbershopId, hash]));
  });

  afterAll(async () => {
    if (fx) {
      await pool.query("DELETE FROM public.barbershop_api_keys WHERE barbershop_id = $1", [fx.barbershopId]).catch(() => {});
      await deletePublicRoutesFixtures([fx.barbershopId]);
    }
  });

  const panelPost = (date: string, time: string) =>
    request(app)
      .post("/api/appointments")
      .set("X-Forwarded-For", ip())
      .set("Authorization", `Bearer ${token}`)
      .send({ client_id: clientId, barber_id: fx!.barberId, service_id: serviceId, scheduled_date: date, scheduled_time: time });

  const panelPatch = (id: string, body: object) =>
    request(app).patch(`/api/appointments/${id}`).set("X-Forwarded-For", ip()).set("Authorization", `Bearer ${token}`).send(body);

  const countOn = async (date: string) =>
    (await pool.query<{ n: number }>("SELECT count(*)::int AS n FROM public.appointments WHERE barbershop_id = $1 AND scheduled_date = $2::date", [fx!.barbershopId, date])).rows[0].n;

  const insertOn = async (date: string, time: string, status = "pending") =>
    (
      await pool.query<{ id: string }>(
        `INSERT INTO public.appointments (barbershop_id, client_id, barber_id, service_id, scheduled_date, scheduled_time, duration_minutes, price, commission_amount, status)
         VALUES ($1, $2, $3, $4, $5::date, $6::time, 30, 35, 14, $7) RETURNING id`,
        [fx!.barbershopId, clientId, fx!.barberId, serviceId, date, time, status],
      )
    ).rows[0].id;

  it("painel POST: domingo fechado → 400 e nada gravado", async () => {
    if (!fx) return;
    const before = await countOn(sunday);
    const r = await panelPost(sunday, "10:00");
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/fechada neste dia/);
    expect(r.body.code).toBe("CLOSED_DAY");
    expect(await countOn(sunday)).toBe(before);
  });

  it("painel POST: feriado (barbershop_closures closed) → 400", async () => {
    if (!fx) return;
    const r = await panelPost(holiday, "10:00");
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/fechada nesta data/);
  });

  it("painel POST: fora do expediente em dia aberto → 400; dentro do expediente → 201", async () => {
    if (!fx) return;
    const late = await panelPost(weekday, "18:00");
    expect(late.status).toBe(400);
    expect(late.body.error).toBe("Horário fora do funcionamento da barbearia (09:00 às 18:00).");
    const early = await panelPost(weekday, "07:00");
    expect(early.status).toBe(400);
    const ok = await panelPost(weekday, "10:00");
    expect(ok.status).toBe(201);
  });

  it("painel PATCH: remarcar para domingo → 400 e o agendamento fica onde estava", async () => {
    if (!fx) return;
    const id = await insertOn(weekday, "11:00");
    const r = await panelPatch(id, { scheduled_date: sunday, scheduled_time: "11:00" });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/fechada neste dia/);
    const row = await pool.query<{ d: string }>("SELECT scheduled_date::text AS d FROM public.appointments WHERE id = $1", [id]);
    expect(row.rows[0].d).toBe(weekday);
    const late = await panelPatch(id, { scheduled_time: "17:45" });
    expect(late.status).toBe(400);
    expect(late.body.error).toMatch(/fora do funcionamento/);
  });

  it("painel PATCH: editar observações/cancelar agendamento antigo em dia fechado continua permitido", async () => {
    if (!fx) return;
    const id = await insertOn(sunday, "10:00");
    const same = await panelPatch(id, { scheduled_date: sunday, scheduled_time: "10:00", notes: "obs" });
    expect(same.status).toBe(200);
    const cancel = await panelPatch(id, { status: "cancelled" });
    expect(cancel.status).toBe(200);
  });

  it("link público: domingo fechado e fora do expediente → 400", async () => {
    if (!fx) return;
    const body = (date: string, time: string, i: number) => ({
      service_id: serviceId,
      barber_id: fx!.barberId,
      scheduled_date: date,
      scheduled_time: time,
      client_name: `Cliente Fechado ${i}`,
      client_phone: `5511988880${String(100 + i)}`,
    });
    const sun = await request(app).post(`/api/public/${slug}/appointments`).set("X-Forwarded-For", ip()).send(body(sunday, "10:00", 1));
    expect(sun.status).toBe(400);
    expect(sun.body.error).toMatch(/não abre|fechada/);
    const late = await request(app).post(`/api/public/${slug}/appointments`).set("X-Forwarded-For", ip()).send(body(weekday, "19:00", 2));
    expect(late.status).toBe(400);
  });

  it("/tools create_appointment: domingo fechado → 400", async () => {
    if (!fx) return;
    const r = await request(app)
      .post("/api/tools/create_appointment")
      .set("X-Forwarded-For", ip())
      .set("x-api-key", toolsKey)
      .send({ client_id: clientId, barber_id: fx.barberId, service_id: serviceId, date: sunday, time: "10:00" });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/fechada neste dia/);
  });

  it("agente createAppointment: domingo fechado / fora do expediente → erro OUT_OF_HOURS; dia aberto → cria", async () => {
    if (!fx) return;
    const sun = (await createAppointment(fx.barbershopId, { client_id: clientId, barber_id: fx.barberId, service_ids: [serviceId], date: sunday, time: "10:00" })) as { error?: string; code?: string; id?: string };
    expect(sun.id).toBeUndefined();
    expect(sun.code).toBe("OUT_OF_HOURS");
    expect(sun.error).toMatch(/fechada neste dia/);
    const late = (await createAppointment(fx.barbershopId, { client_id: clientId, barber_id: fx.barberId, service_ids: [serviceId], date: weekday, time: "20:00" })) as { error?: string; id?: string };
    expect(late.id).toBeUndefined();
    expect(late.error).toMatch(/fora do funcionamento/);
    const ok = (await createAppointment(fx.barbershopId, { client_id: clientId, barber_id: fx.barberId, service_ids: [serviceId], date: weekday, time: "15:00" })) as { error?: string; id?: string };
    expect(ok.error).toBeUndefined();
    expect(ok.id).toBeTruthy();
  });

  it("agente rescheduleAppointmentByAgent: remarcar para domingo → erro e nada muda", async () => {
    if (!fx) return;
    const id = await insertOn(weekday, "16:00");
    const r = (await rescheduleAppointmentByAgent(fx.barbershopId, id, clientPhone, { date: sunday, time: "10:00" })) as { error?: string; code?: string };
    expect(r.error).toMatch(/fechada neste dia/);
    const row = await pool.query<{ d: string }>("SELECT scheduled_date::text AS d FROM public.appointments WHERE id = $1", [id]);
    expect(row.rows[0].d).toBe(weekday);
  });

  it("business_hours vazio ({}) → painel não bloqueia (barbearia não configurada)", async () => {
    if (!fx) return;
    await pool.query("UPDATE public.barbershops SET business_hours = '{}'::jsonb WHERE id = $1", [fx.barbershopId]);
    try {
      const r = await panelPost(sunday, "10:00");
      expect(r.status).toBe(201);
    } finally {
      await pool.query("UPDATE public.barbershops SET business_hours = $2::jsonb WHERE id = $1", [fx.barbershopId, JSON.stringify(WEEK)]);
    }
  });
});

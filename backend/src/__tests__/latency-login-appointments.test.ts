import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import type { PoolClient } from "pg";
import { app } from "../app.js";
import { pool } from "../db.js";
import { config } from "../config.js";
import { lockBarberDay } from "../lib/booking-lock.js";
import { createPublicRoutesFixtures, deletePublicRoutesFixtures, type PublicRoutesFixture } from "./helpers/public-routes.js";

let ipSeq = 0;
const freshIp = () => "10.77." + Math.floor(ipSeq / 250) % 250 + "." + ((ipSeq++ % 250) + 1);

/**
 * Latência de login e de criação/edição de agendamentos: garante que as otimizações
 * (perfil hidratado no login, pular lock/lembretes quando o horário não muda) não mudam o comportamento.
 */
describe("Latência: login hidratado + POST/PATCH de agendamentos", () => {
  let fx: PublicRoutesFixture | null = null;
  let token = "";
  let clientId = "";
  let serviceId = "";
  let service2Id = "";
  let openDate = "";
  let sundayDate = "";
  let otherDate = "";
  const email = "latency-" + Date.now() + "@test.local";
  const password = "senha-de-teste-123";
  let profileId = "";

  const insertAppt = async (date: string, time: string, status = "pending"): Promise<string> => {
    const r = await pool.query<{ id: string }>(
      "INSERT INTO public.appointments (barbershop_id, client_id, barber_id, service_id, scheduled_date, scheduled_time, duration_minutes, price, commission_amount, status)" +
        " VALUES ($1, $2, $3, $4, $5::date, $6::time, 30, 35, 14, $7) RETURNING id",
      [fx!.barbershopId, clientId, fx!.barberId, serviceId, date, time, status]
    );
    await pool.query(
      "INSERT INTO public.appointment_services (appointment_id, service_id, price, duration_minutes, service_name, position) VALUES ($1, $2, 35, 30, 'Corte', 0)",
      [r.rows[0].id, serviceId]
    );
    return r.rows[0].id;
  };
  const clearAppts = async () => {
    await pool.query("DELETE FROM public.scheduled_messages WHERE barbershop_id = $1", [fx!.barbershopId]);
    await pool.query(
      "DELETE FROM public.appointment_services WHERE appointment_id IN (SELECT id FROM public.appointments WHERE barbershop_id = $1)",
      [fx!.barbershopId]
    );
    await pool.query("DELETE FROM public.appointments WHERE barbershop_id = $1", [fx!.barbershopId]);
  };
  const queueReminder = async (id: string, kind: "24h" | "2h" = "24h") => {
    await pool.query(
      "INSERT INTO public.scheduled_messages (barbershop_id, type, to_phone, payload_json, status, run_after, dedupe_key)" +
        " VALUES ($1, $2, '5511999990002', '{}'::jsonb, 'queued', now() + interval '1 day', $3)",
      [fx!.barbershopId, "reminder_" + kind, "reminder_" + kind + ":" + id]
    );
  };
  const reminderStatuses = async (id: string) =>
    (
      await pool.query<{ status: string; dedupe_key: string }>(
        "SELECT status, dedupe_key FROM public.scheduled_messages WHERE dedupe_key IN ($1, $2) ORDER BY created_at, dedupe_key",
        ["reminder_24h:" + id, "reminder_2h:" + id]
      )
    ).rows;
  const queuedCount = async (id: string) => reminderStatuses(id).then((rows) => rows.filter((r) => r.status === "queued").length);

  const patch = (id: string, body: object) =>
    request(app).patch("/api/appointments/" + id).set("X-Forwarded-For", freshIp()).set("Authorization", "Bearer " + token).send(body);
  const post = (body: object) =>
    request(app).post("/api/appointments").set("X-Forwarded-For", freshIp()).set("Authorization", "Bearer " + token).send(body);

  /** Segura o lock do barbeiro/dia em outra conexão (simula outro agendamento em andamento). */
  const holdLock = async (date: string): Promise<PoolClient> => {
    const c = await pool.connect();
    await c.query("BEGIN");
    await lockBarberDay(c, fx!.barberId, date);
    return c;
  };
  const releaseLock = async (c: PoolClient) => {
    await c.query("ROLLBACK").catch(() => undefined);
    c.release();
  };

  beforeAll(async () => {
    fx = await createPublicRoutesFixtures({ appointmentOffsetDays: 1, appointmentTime: "09:00" });
    clientId = (await pool.query<{ id: string }>("SELECT id FROM public.clients WHERE barbershop_id = $1 LIMIT 1", [fx.barbershopId])).rows[0].id;
    serviceId = (await pool.query<{ id: string }>("SELECT id FROM public.services WHERE barbershop_id = $1 LIMIT 1", [fx.barbershopId])).rows[0].id;
    service2Id = (
      await pool.query<{ id: string }>(
        "INSERT INTO public.services (barbershop_id, name, price, duration_minutes, is_active) VALUES ($1, 'Barba', 25, 30, true) RETURNING id",
        [fx.barbershopId]
      )
    ).rows[0].id;
    openDate = (
      await pool.query<{ d: string }>(
        "SELECT d::date::text AS d FROM generate_series(CURRENT_DATE + 3, CURRENT_DATE + 10, '1 day') d WHERE extract(dow from d) <> 0 ORDER BY d LIMIT 1"
      )
    ).rows[0].d;
    otherDate = (
      await pool.query<{ d: string }>(
        "SELECT d::date::text AS d FROM generate_series($1::date + 1, $1::date + 8, '1 day') d WHERE extract(dow from d) <> 0 ORDER BY d LIMIT 1",
        [openDate]
      )
    ).rows[0].d;
    sundayDate = (
      await pool.query<{ d: string }>(
        "SELECT d::date::text AS d FROM generate_series(CURRENT_DATE + 3, CURRENT_DATE + 10, '1 day') d WHERE extract(dow from d) = 0 ORDER BY d LIMIT 1"
      )
    ).rows[0].d;
    const hash = await bcrypt.hash(password, 4);
    profileId = (
      await pool.query<{ id: string }>(
        "INSERT INTO public.profiles (user_id, barbershop_id, full_name, role, email, password_hash) VALUES (gen_random_uuid(), $1, 'Dono Teste', 'admin', $2, $3) RETURNING id",
        [fx.barbershopId, email, hash]
      )
    ).rows[0].id;
    token = jwt.sign(
      { profileId, barbershopId: fx.barbershopId, role: "admin", email },
      config.jwtSecret ?? "test-secret"
    );
  });

  afterAll(async () => {
    if (!fx) return;
    await clearAppts();
    if (profileId) await pool.query("DELETE FROM public.profiles WHERE id = $1", [profileId]);
    await deletePublicRoutesFixtures([fx.barbershopId]);
  });

  describe("POST /api/auth/login", () => {
    it("mantém token + profile (campos antigos) e devolve me igual ao GET /api/auth/me", async () => {
      if (!fx) return;
      const res = await request(app).post("/api/auth/login").set("X-Forwarded-For", freshIp()).send({ email, password });
      expect(res.status).toBe(200);
      expect(typeof res.body.token).toBe("string");
      expect(res.body.profile).toEqual({
        id: profileId,
        email,
        full_name: "Dono Teste",
        barbershop_id: fx.barbershopId,
        role: "admin",
        must_change_password: false,
        billing_plan: "pro",
      });
      expect(res.body.me).toBeTruthy();
      const me = await request(app).get("/api/auth/me").set("Authorization", "Bearer " + res.body.token);
      expect(me.status).toBe(200);
      expect(res.body.me).toEqual(me.body);
      expect(Array.isArray(res.body.me.barbershops)).toBe(true);
    });

    it("senha errada continua 401 sem token", async () => {
      const res = await request(app).post("/api/auth/login").set("X-Forwarded-For", freshIp()).send({ email, password: "errada" });
      expect(res.status).toBe(401);
      expect(res.body.token).toBeUndefined();
    });
  });

  describe("PATCH /api/appointments/:id", () => {
    it("reenviar mesma data/hora + observações NÃO espera o lock do barbeiro/dia e NÃO mexe nos lembretes", async () => {
      if (!fx) return;
      await clearAppts();
      const id = await insertAppt(openDate, "10:00");
      await queueReminder(id, "24h");
      await queueReminder(id, "2h");
      const prevTimeout = process.env.BOOKING_LOCK_TIMEOUT_MS;
      process.env.BOOKING_LOCK_TIMEOUT_MS = "400";
      const holder = await holdLock(openDate);
      try {
        const started = Date.now();
        const res = await patch(id, { status: "pending", scheduled_date: openDate, scheduled_time: "10:00", notes: "só observação" });
        expect(res.status).toBe(200);
        expect(Date.now() - started).toBeLessThan(3000);
        expect(res.body.notes).toBe("só observação");
        expect(res.body.current_service_ids).toBeUndefined();
        expect(Array.isArray(res.body.service_ids)).toBe(true);
      } finally {
        await releaseLock(holder);
        if (prevTimeout === undefined) delete process.env.BOOKING_LOCK_TIMEOUT_MS;
        else process.env.BOOKING_LOCK_TIMEOUT_MS = prevTimeout;
      }
      expect(await queuedCount(id)).toBe(2);
      expect((await reminderStatuses(id)).every((r) => r.status === "queued")).toBe(true);
    });

    it("mudar o horário continua respeitando o lock (409 quando ocupado por outra transação)", async () => {
      if (!fx) return;
      await clearAppts();
      const id = await insertAppt(openDate, "10:00");
      const prevTimeout = process.env.BOOKING_LOCK_TIMEOUT_MS;
      process.env.BOOKING_LOCK_TIMEOUT_MS = "300";
      const holder = await holdLock(openDate);
      try {
        const res = await patch(id, { scheduled_date: openDate, scheduled_time: "11:00" });
        expect(res.status).toBe(409);
      } finally {
        await releaseLock(holder);
        if (prevTimeout === undefined) delete process.env.BOOKING_LOCK_TIMEOUT_MS;
        else process.env.BOOKING_LOCK_TIMEOUT_MS = prevTimeout;
      }
      const t = await pool.query("SELECT to_char(scheduled_time,'HH24:MI') AS t FROM public.appointments WHERE id = $1", [id]);
      expect(t.rows[0].t).toBe("10:00");
    });

    it("mudar o horário para um já ocupado continua 409; para um livre, 200 e lembretes reagendados", async () => {
      if (!fx) return;
      await clearAppts();
      const id = await insertAppt(openDate, "10:00");
      await insertAppt(openDate, "14:00");
      await queueReminder(id, "24h");
      const conflict = await patch(id, { scheduled_date: openDate, scheduled_time: "14:00" });
      expect(conflict.status).toBe(409);
      const ok = await patch(id, { scheduled_date: openDate, scheduled_time: "11:00" });
      expect(ok.status).toBe(200);
      const rows = await reminderStatuses(id);
      expect(rows.some((r) => r.status === "skipped")).toBe(true);
    });

    it("mudar para domingo (fechado) continua 400 CLOSED_DAY; mesma data/hora reenviada em dia fechado continua editável", async () => {
      if (!fx) return;
      await clearAppts();
      const id = await insertAppt(openDate, "10:00");
      const res = await patch(id, { scheduled_date: sundayDate, scheduled_time: "10:00" });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe("CLOSED_DAY");
      const sundayAppt = await insertAppt(sundayDate, "10:00");
      const edit = await patch(sundayAppt, { scheduled_date: sundayDate, scheduled_time: "10:00", notes: "antigo" });
      expect(edit.status).toBe(200);
    });

    it("mudar para outra data usa o lock da data de destino", async () => {
      if (!fx) return;
      await clearAppts();
      const id = await insertAppt(openDate, "10:00");
      const prevTimeout = process.env.BOOKING_LOCK_TIMEOUT_MS;
      process.env.BOOKING_LOCK_TIMEOUT_MS = "300";
      const holder = await holdLock(otherDate);
      try {
        const res = await patch(id, { scheduled_date: otherDate, scheduled_time: "10:00" });
        expect(res.status).toBe(409);
      } finally {
        await releaseLock(holder);
        if (prevTimeout === undefined) delete process.env.BOOKING_LOCK_TIMEOUT_MS;
        else process.env.BOOKING_LOCK_TIMEOUT_MS = prevTimeout;
      }
    });

    it("trocar serviços (mesma duração) mantém lembretes coerentes: reagenda; mesmos serviços reenviados não mexe", async () => {
      if (!fx) return;
      await clearAppts();
      const id = await insertAppt(openDate, "10:00");
      await queueReminder(id, "24h");
      const same = await patch(id, { scheduled_date: openDate, scheduled_time: "10:00", service_ids: [serviceId] });
      expect(same.status).toBe(200);
      expect(await queuedCount(id)).toBe(1);
      const changed = await patch(id, { scheduled_date: openDate, scheduled_time: "10:00", service_ids: [service2Id] });
      expect(changed.status).toBe(200);
      expect(changed.body.service_ids).toEqual([service2Id]);
      const rows = await reminderStatuses(id);
      expect(rows.some((r) => r.status === "skipped")).toBe(true);
    });

    it("status → cancelled / completed cancela lembretes pendentes; reenviar o mesmo status não mexe", async () => {
      if (!fx) return;
      await clearAppts();
      const a = await insertAppt(openDate, "10:00");
      await queueReminder(a, "24h");
      const sameStatus = await patch(a, { status: "pending", scheduled_date: openDate, scheduled_time: "10:00" });
      expect(sameStatus.status).toBe(200);
      expect(await queuedCount(a)).toBe(1);
      const done = await patch(a, { status: "completed", completed_time: "10:30" });
      expect(done.status).toBe(200);
      expect(await queuedCount(a)).toBe(0);

      const b = await insertAppt(openDate, "15:00");
      await queueReminder(b, "24h");
      const cancelled = await patch(b, { status: "cancelled" });
      expect(cancelled.status).toBe(200);
      expect(cancelled.body.status).toBe("cancelled");
      expect(await queuedCount(b)).toBe(0);
    });

    it("reativar cancelado para horário ocupado continua 409", async () => {
      if (!fx) return;
      await clearAppts();
      const a = await insertAppt(openDate, "10:00", "cancelled");
      await insertAppt(openDate, "10:00");
      const res = await patch(a, { status: "confirmed", scheduled_date: openDate, scheduled_time: "10:00" });
      expect(res.status).toBe(409);
    });
  });

  describe("POST /api/appointments", () => {
    it("201 com o mesmo formato de resposta e serviços gravados em ordem", async () => {
      if (!fx) return;
      await clearAppts();
      const res = await post({
        client_id: clientId,
        barber_id: fx.barberId,
        service_ids: [service2Id, serviceId],
        scheduled_date: openDate,
        scheduled_time: "10:00",
        notes: "obs",
      });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        barbershop_id: fx.barbershopId,
        client_id: clientId,
        barber_id: fx.barberId,
        service_id: service2Id,
        duration_minutes: 60,
        status: "pending",
        notes: "obs",
        service_ids: [service2Id, serviceId],
        service_names: ["Barba", "Corte Public Test"],
      });
      const rows = await pool.query(
        "SELECT service_id, position FROM public.appointment_services WHERE appointment_id = $1 ORDER BY position",
        [res.body.id]
      );
      expect(rows.rows.map((r: { service_id: string }) => r.service_id)).toEqual([service2Id, serviceId]);
      expect(Number(res.body.price)).toBe(60);
    });

    it("mantém as guardas: conflito 409, domingo fechado 400, cliente/barbeiro de outro tenant 404, serviço inexistente 404", async () => {
      if (!fx) return;
      await clearAppts();
      const base = { client_id: clientId, barber_id: fx.barberId, service_id: serviceId, scheduled_date: openDate, scheduled_time: "10:00" };
      expect((await post(base)).status).toBe(201);
      const conflict = await post({ ...base, scheduled_time: "10:15" });
      expect(conflict.status).toBe(409);
      const closed = await post({ ...base, scheduled_date: sundayDate });
      expect(closed.status).toBe(400);
      expect(closed.body.code).toBe("CLOSED_DAY");
      const foreignClient = await post({ ...base, client_id: "00000000-0000-4000-8000-000000000123", scheduled_time: "15:00" });
      expect(foreignClient.status).toBe(404);
      const foreignBarber = await post({ ...base, barber_id: "00000000-0000-4000-8000-000000000124", scheduled_time: "15:00" });
      expect(foreignBarber.status).toBe(404);
      const missingService = await post({ ...base, service_id: "00000000-0000-4000-8000-000000000125", scheduled_time: "15:00" });
      expect(missingService.status).toBe(404);
    });

    it("erro de tenant tem precedência sobre serviço inexistente (mesma ordem de antes)", async () => {
      if (!fx) return;
      const res = await post({
        client_id: "00000000-0000-4000-8000-000000000123",
        barber_id: fx.barberId,
        service_id: "00000000-0000-4000-8000-000000000125",
        scheduled_date: openDate,
        scheduled_time: "16:00",
      });
      expect(res.status).toBe(404);
      expect(String(res.body.error)).toMatch(/Cliente/);
    });
  });
});

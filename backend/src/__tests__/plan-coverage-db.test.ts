/**
 * applyPlanCoverage contra o Postgres local (ADR 0006): preço, comissão, cota, cancelamento e suspensão.
 * Requires a running PostgreSQL instance (same as other DB tests); skips otherwise.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { pool } from "../db.js";
import { applyPlanCoverage, planBalanceForClient } from "../agenda/plan-coverage.js";

const slug = `test-plan-cov-${Date.now()}`;
const db = { up: false };
let shopId = "";
let clientId = "";
let barberId = "";
let corteId = "";
let barbaId = "";
let subscriptionId = "";

async function book(date: string, serviceIds: string[], status = "pending"): Promise<string> {
  const a = await pool.query<{ id: string }>(
    `INSERT INTO public.appointments
       (barbershop_id, client_id, barber_id, service_id, scheduled_date, scheduled_time, duration_minutes, price, commission_amount, status)
     VALUES ($1, $2, $3, $4, $5::date, '10:00', 30, 0, 0, $6) RETURNING id`,
    [shopId, clientId, barberId, serviceIds[0], date, status],
  );
  const id = a.rows[0]!.id;
  for (let pos = 0; pos < serviceIds.length; pos++) {
    const price = serviceIds[pos] === corteId ? 50 : 30;
    await pool.query(
      `INSERT INTO public.appointment_services (appointment_id, service_id, price, duration_minutes, service_name, position)
       VALUES ($1, $2, $3, 30, 'x', $4)`,
      [id, serviceIds[pos], price, pos],
    );
  }
  return id;
}

async function appt(id: string) {
  const r = await pool.query<{ price: string; commission_amount: string }>(
    `SELECT price::text, commission_amount::text FROM public.appointments WHERE id = $1`,
    [id],
  );
  return { price: Number(r.rows[0]!.price), commission: Number(r.rows[0]!.commission_amount) };
}

describe("plan coverage (DB)", () => {
  beforeAll(async () => {
    try {
      await pool.query("SELECT 1 FROM public.barbershop_plan_items LIMIT 1");
      db.up = true;
    } catch {
      console.warn("[plan-coverage-db.test] DB or migration not available — skipping");
      return;
    }
    shopId = (
      await pool.query<{ id: string }>(
        `INSERT INTO public.barbershops (name, phone, billing_plan, slug, business_hours)
         VALUES ('Plan Cov', '5511000000000', 'pro', $1, '{}'::jsonb) RETURNING id`,
        [slug],
      )
    ).rows[0]!.id;
    clientId = (
      await pool.query<{ id: string }>(
        `INSERT INTO public.clients (barbershop_id, name, phone) VALUES ($1, 'Assinante', '5511000000002') RETURNING id`,
        [shopId],
      )
    ).rows[0]!.id;
    barberId = (
      await pool.query<{ id: string }>(
        `INSERT INTO public.barbers (barbershop_id, name, commission_percentage) VALUES ($1, 'Lucas', 50) RETURNING id`,
        [shopId],
      )
    ).rows[0]!.id;
    corteId = (
      await pool.query<{ id: string }>(
        `INSERT INTO public.services (barbershop_id, name, price, duration_minutes) VALUES ($1, 'Corte', 50, 30) RETURNING id`,
        [shopId],
      )
    ).rows[0]!.id;
    barbaId = (
      await pool.query<{ id: string }>(
        `INSERT INTO public.services (barbershop_id, name, price, duration_minutes) VALUES ($1, 'Barba', 30, 30) RETURNING id`,
        [shopId],
      )
    ).rows[0]!.id;
    const planId = (
      await pool.query<{ id: string }>(
        `INSERT INTO public.barbershop_plans (barbershop_id, name, price, billing_cycle) VALUES ($1, 'Clube', 100, 'monthly') RETURNING id`,
        [shopId],
      )
    ).rows[0]!.id;
    await pool.query(
      `INSERT INTO public.barbershop_plan_items (plan_id, service_id, quantity_per_cycle) VALUES ($1, $2, 1)`,
      [planId, corteId],
    );
    subscriptionId = (
      await pool.query<{ id: string }>(
        `INSERT INTO public.client_plan_subscriptions (barbershop_id, client_id, plan_id, billing_day, next_billing_date, started_at)
         VALUES ($1, $2, $3, 1, '2030-02-01', '2029-12-01') RETURNING id`,
        [shopId, clientId, planId],
      )
    ).rows[0]!.id;
  });

  afterAll(async () => {
    if (shopId) await pool.query(`DELETE FROM public.barbershops WHERE id = $1`, [shopId]).catch(() => {});
  });

  it("covers the plan item at zero and keeps commission on the list price", async () => {
    if (!db.up) return;
    const id = await book("2030-01-10", [corteId, barbaId]);
    const res = await applyPlanCoverage(pool, id, { today: "2030-01-05" });
    expect(res?.map((r) => r.covered)).toEqual([true, false]);
    // Corte coberto (0) + Barba avulsa (30); comissão 50% sobre 50 + 30.
    expect(await appt(id)).toEqual({ price: 30, commission: 40 });
  });

  it("second booking in the same cycle exhausts the quota; cancelling the first frees it", async () => {
    if (!db.up) return;
    const second = await book("2030-01-20", [corteId]);
    const r1 = await applyPlanCoverage(pool, second, { today: "2030-01-05" });
    expect(r1?.[0]).toMatchObject({ covered: false, reason: "quota_exhausted" });
    expect((await appt(second)).price).toBe(0); // nada coberto antes nem depois: preço gravado fica como está

    await pool.query(
      `UPDATE public.appointments SET status = 'cancelled' WHERE client_id = $1 AND scheduled_date = '2030-01-10'`,
      [clientId],
    );
    const r2 = await applyPlanCoverage(pool, second, { today: "2030-01-05" });
    expect(r2?.[0]).toMatchObject({ covered: true, remaining_after: 0 });
  });

  it("moving a covered booking to a cycle with no balance charges the list price again", async () => {
    if (!db.up) return;
    const other = await book("2030-02-05", [corteId]);
    await applyPlanCoverage(pool, other, { today: "2030-01-05" });
    const moving = await book("2030-01-25", [corteId]);
    await pool.query(`UPDATE public.appointments SET status = 'cancelled' WHERE scheduled_date = '2030-01-20' AND client_id = $1`, [clientId]);
    await applyPlanCoverage(pool, moving, { today: "2030-01-05" });
    expect((await appt(moving)).price).toBe(0);
    await pool.query(`UPDATE public.appointments SET scheduled_date = '2030-02-15' WHERE id = $1`, [moving]);
    const res = await applyPlanCoverage(pool, moving, { today: "2030-01-05" });
    expect(res?.[0]).toMatchObject({ covered: false, reason: "quota_exhausted" });
    expect(await appt(moving)).toEqual({ price: 50, commission: 25 });
  });

  it("public-link reschedule never grants coverage the booking did not have", async () => {
    if (!db.up) return;
    const id = await book("2030-04-10", [corteId]);
    const res = await applyPlanCoverage(pool, id, { today: "2030-01-05", allowNewCoverage: false });
    expect(res).toBeNull();
    expect((await appt(id)).price).toBe(0); // preço gravado pelo helper, sem cobertura marcada
    const items = await pool.query(`SELECT covered_by_plan FROM public.appointment_services WHERE appointment_id = $1`, [id]);
    expect(items.rows[0]?.covered_by_plan).toBe(false);
  });

  it("an open charge 10 days past due suspends the benefit", async () => {
    if (!db.up) return;
    await pool.query(
      `INSERT INTO public.plan_pix_charges (subscription_id, barbershop_id, amount, due_date, status)
       VALUES ($1, $2, 100, '2030-01-01', 'sent')`,
      [subscriptionId, shopId],
    );
    const id = await book("2030-03-10", [corteId]);
    const res = await applyPlanCoverage(pool, id, { today: "2030-01-11" });
    expect(res?.[0]).toMatchObject({ covered: false, reason: "suspended_overdue" });
    const balance = await planBalanceForClient(pool, shopId, clientId);
    expect(balance[0]?.oldest_open_due_date).toBe("2030-01-01");
  });
});

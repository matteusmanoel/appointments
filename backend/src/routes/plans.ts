import type { PoolClient } from "pg";
import { Router, Request, Response } from "express";
import { z } from "zod";
import { pool } from "../db.js";
import { requireJwt, getBarbershopId } from "../middleware/auth.js";
import { ADMIN_MANAGER, ALL_ROLES, READ_METHODS, accessRules } from "../middleware/rbac.js";
import {
  AUTO_BILLING_OFF_REASON,
  SUBSCRIPTION_CANCELLED_REASON,
  cancelQueuedPlanBilling,
  enqueueManualCharge,
  ensureAutoBillingQueued,
  recordPlanChargeReceipt,
} from "../outbound/plan-billing.js";
import { barbershopTimezone } from "../outbound/dispatch-gate.js";
import { OPEN_PLAN_CHARGE_STATUSES, PLAN_OVERDUE_SUSPEND_DAYS, planBalanceForClient } from "../agenda/plan-coverage.js";
import { requireTenantRefs, uuidParam } from "../lib/tenant-refs.js";
import { DAILY_CAP_REACHED_MESSAGE, dispatchWaitMessage } from "../outbound/dispatch-policy.js";

export const plansRouter = Router();
plansRouter.use(requireJwt);
// RBAC: planos/assinaturas/cobranças — todos consultam; criar/alterar/cobrar só admin/manager.
plansRouter.use(accessRules([{ methods: READ_METHODS, path: /^\//, roles: ALL_ROLES }], ADMIN_MANAGER));
plansRouter.param("id", uuidParam);

const billingCycleEnum = z.enum(["monthly", "quarterly", "yearly"]);

/** Cota por serviço no ciclo (ADR 0006). quantity_per_cycle null = ilimitado. */
const planItem = z.object({
  service_id: z.string().uuid(),
  quantity_per_cycle: z.number().int().positive().nullable(),
});

const planItems = z
  .array(planItem)
  .max(50)
  .refine((items) => new Set(items.map((i) => i.service_id)).size === items.length, {
    message: "Serviço repetido no plano",
  });

const planBody = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(500).optional(),
  items: planItems.optional().default([]),
  price: z.number().nonnegative(),
  billing_cycle: billingCycleEnum.optional().default("monthly"),
  is_active: z.boolean().optional(),
});

const createPlanBody = planBody;
const updatePlanBody = z.object({
  name: z.string().min(1).max(120).optional(),
  description: z.string().max(500).optional(),
  items: planItems.optional(),
  price: z.number().nonnegative().optional(),
  billing_cycle: billingCycleEnum.optional(),
  is_active: z.boolean().optional(),
});

type Queryable = Pick<PoolClient, "query">;

async function replacePlanItems(db: Queryable, planId: string, items: z.infer<typeof planItem>[]): Promise<void> {
  await db.query(`DELETE FROM public.barbershop_plan_items WHERE plan_id = $1`, [planId]);
  for (const item of items) {
    await db.query(
      `INSERT INTO public.barbershop_plan_items (plan_id, service_id, quantity_per_cycle) VALUES ($1, $2, $3)`,
      [planId, item.service_id, item.quantity_per_cycle],
    );
  }
}

// ─── Plans CRUD ───────────────────────────────────────────────────────────────

plansRouter.get("/", async (req: Request, res: Response) => {
  try {
    const barbershopId = getBarbershopId(req);
    const r = await pool.query(
      `SELECT p.id, p.name, p.description, p.price, p.billing_cycle,
              p.is_active, p.created_at, p.updated_at,
              COALESCE(
                (SELECT json_agg(json_build_object('service_id', s.id, 'name', s.name,
                                                   'quantity_per_cycle', i.quantity_per_cycle) ORDER BY s.name)
                 FROM public.barbershop_plan_items i
                 JOIN public.services s ON s.id = i.service_id AND s.barbershop_id = $1
                 WHERE i.plan_id = p.id),
                '[]'::json
              ) AS items,
              (SELECT count(*)::int FROM public.client_plan_subscriptions cs
                WHERE cs.plan_id = p.id AND cs.status = 'active') AS active_subscribers
       FROM public.barbershop_plans p
       WHERE p.barbershop_id = $1
       ORDER BY p.is_active DESC, p.price ASC`,
      [barbershopId]
    );
    res.json(r.rows);
  } catch (e) {
    console.error("[plans] list:", e);
    res.status(500).json({ error: "Failed to list plans" });
  }
});

plansRouter.post("/", async (req: Request, res: Response) => {
  const parsed = createPlanBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  const barbershopId = getBarbershopId(req);
  const d = parsed.data;
  if (!(await requireTenantRefs(res, barbershopId, { services: d.items.map((i) => i.service_id) }))) return;
  const tx = await pool.connect();
  try {
    await tx.query("BEGIN");
    const r = await tx.query<{ id: string }>(
      `INSERT INTO public.barbershop_plans
         (barbershop_id, name, description, price, billing_cycle, is_active, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, now())
       RETURNING id`,
      [barbershopId, d.name, d.description ?? null, d.price, d.billing_cycle, d.is_active ?? true]
    );
    const id = r.rows[0]!.id;
    await replacePlanItems(tx, id, d.items);
    await tx.query("COMMIT");
    res.status(201).json({ id });
  } catch (e) {
    await tx.query("ROLLBACK").catch(() => undefined);
    console.error("[plans] create:", e);
    res.status(500).json({ error: "Failed to create plan" });
  } finally {
    tx.release();
  }
});

plansRouter.put("/:id", async (req: Request, res: Response) => {
  const parsed = updatePlanBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  const barbershopId = getBarbershopId(req);
  const { id } = req.params;
  const d = parsed.data;
  if (d.items && !(await requireTenantRefs(res, barbershopId, { services: d.items.map((i) => i.service_id) }))) return;
  const fields: string[] = [];
  const vals: unknown[] = [id, barbershopId];
  const add = (col: string, v: unknown) => {
    if (v === undefined) return;
    vals.push(v);
    fields.push(`${col} = $${vals.length}`);
  };
  add("name", d.name);
  add("description", d.description);
  add("price", d.price);
  add("billing_cycle", d.billing_cycle);
  add("is_active", d.is_active);
  if (fields.length === 0 && !d.items) { res.status(400).json({ error: "No fields to update" }); return; }
  fields.push(`updated_at = now()`);
  const tx = await pool.connect();
  try {
    await tx.query("BEGIN");
    const r = await tx.query(
      `UPDATE public.barbershop_plans SET ${fields.join(", ")}
       WHERE id = $1 AND barbershop_id = $2 RETURNING id`,
      vals
    );
    if (!r.rows[0]) {
      await tx.query("ROLLBACK");
      res.status(404).json({ error: "Plan not found" });
      return;
    }
    // Mudar a cota vale daqui em diante: atendimentos já gravados mantêm a cobertura que tiveram.
    if (d.items) await replacePlanItems(tx, id, d.items);
    await tx.query("COMMIT");
    res.json({ ok: true });
  } catch (e) {
    await tx.query("ROLLBACK").catch(() => undefined);
    console.error("[plans] update:", e);
    res.status(500).json({ error: "Failed to update plan" });
  } finally {
    tx.release();
  }
});

plansRouter.delete("/:id", async (req: Request, res: Response) => {
  try {
    const barbershopId = getBarbershopId(req);
    const { id } = req.params;
    await pool.query(
      `UPDATE public.barbershop_plans SET is_active = false, updated_at = now()
       WHERE id = $1 AND barbershop_id = $2`,
      [id, barbershopId]
    );
    res.status(204).end();
  } catch (e) {
    console.error("[plans] delete:", e);
    res.status(500).json({ error: "Failed to deactivate plan" });
  }
});

// ─── Subscriptions ────────────────────────────────────────────────────────────

plansRouter.get("/subscriptions", async (req: Request, res: Response) => {
  try {
    const barbershopId = getBarbershopId(req);
    const r = await pool.query(
      `SELECT s.id, s.status, s.billing_day, s.next_billing_date, s.started_at, s.cancelled_at, s.auto_billing,
              c.id AS client_id, c.name AS client_name, c.phone AS client_phone,
              p.id AS plan_id, p.name AS plan_name, p.price, p.billing_cycle
       FROM public.client_plan_subscriptions s
       JOIN public.clients c ON c.id = s.client_id
       JOIN public.barbershop_plans p ON p.id = s.plan_id
       WHERE s.barbershop_id = $1
       ORDER BY s.status ASC, s.next_billing_date ASC`,
      [barbershopId]
    );
    res.json(r.rows);
  } catch (e) {
    console.error("[plans] subscriptions list:", e);
    res.status(500).json({ error: "Failed to list subscriptions" });
  }
});

const subscriptionCreateBody = z.object({
  client_id: z.string().uuid(),
  plan_id: z.string().uuid(),
  billing_day: z.number().int().min(1).max(28).optional(),
});

plansRouter.post("/subscriptions", async (req: Request, res: Response) => {
  try {
    const barbershopId = getBarbershopId(req);
    const parsed = subscriptionCreateBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
      return;
    }
    const { client_id, plan_id, billing_day } = parsed.data;
    if (!(await requireTenantRefs(res, barbershopId, { clients: [client_id], plans: [plan_id] }))) return;

    const planRow = await pool.query<{ price: string; billing_cycle: string }>(
      `SELECT price, billing_cycle FROM public.barbershop_plans WHERE id = $1 AND barbershop_id = $2 AND is_active = true`,
      [plan_id, barbershopId]
    );
    if (!planRow.rows[0]) { res.status(404).json({ error: "Plan not found or inactive" }); return; }
    const plan = planRow.rows[0];

    const today = new Date();
    const day = Math.min(Math.max(billing_day ?? today.getDate(), 1), 28);
    const nextDate = new Date(today.getFullYear(), today.getMonth(), day);
    if (nextDate <= today) nextDate.setMonth(nextDate.getMonth() + 1);
    const nextBillingStr = nextDate.toISOString().slice(0, 10);

    const sub = await pool.query<{ id: string }>(
      `INSERT INTO public.client_plan_subscriptions
         (barbershop_id, client_id, plan_id, billing_day, next_billing_date)
       VALUES ($1, $2, $3, $4, $5::date)
       RETURNING id`,
      [barbershopId, client_id, plan_id, day, nextBillingStr]
    );
    const subId = sub.rows[0]!.id;

    await pool.query(
      `INSERT INTO public.plan_pix_charges (subscription_id, barbershop_id, amount, due_date, status)
       VALUES ($1, $2, $3::numeric, $4::date, 'pending')`,
      [subId, barbershopId, plan.price, nextBillingStr]
    );

    res.status(201).json({ id: subId, next_billing_date: nextBillingStr });
  } catch (e) {
    console.error("[plans] subscriptions create:", e);
    res.status(500).json({ error: "Failed to create subscription" });
  }
});

plansRouter.put("/subscriptions/:id/cancel", async (req: Request, res: Response) => {
  try {
    const barbershopId = getBarbershopId(req);
    const { id } = req.params;
    const r = await pool.query(
      `UPDATE public.client_plan_subscriptions
       SET status = 'cancelled', cancelled_at = now(), updated_at = now()
       WHERE id = $1 AND barbershop_id = $2 AND status = 'active'
       RETURNING id`,
      [id, barbershopId]
    );
    if (!r.rows[0]) { res.status(404).json({ error: "Subscription not found or not active" }); return; }
    await pool.query(
      `UPDATE public.plan_pix_charges SET status = 'skipped' WHERE subscription_id = $1 AND status IN ('pending', 'sent')`,
      [id]
    );
    await cancelQueuedPlanBilling({ barbershopId, subscriptionId: id, reason: SUBSCRIPTION_CANCELLED_REASON });
    res.json({ ok: true });
  } catch (e) {
    console.error("[plans] subscriptions cancel:", e);
    res.status(500).json({ error: "Failed to cancel subscription" });
  }
});

plansRouter.get("/subscriptions/:id/charges", async (req: Request, res: Response) => {
  try {
    const barbershopId = getBarbershopId(req);
    const { id } = req.params;
    const r = await pool.query(
      `SELECT id, amount, status, due_date, sent_at, paid_at, paid_method, created_at
       FROM public.plan_pix_charges
       WHERE subscription_id = $1 AND barbershop_id = $2
       ORDER BY due_date DESC`,
      [id, barbershopId]
    );
    res.json(r.rows);
  } catch (e) {
    console.error("[plans] charges list:", e);
    res.status(500).json({ error: "Failed to list charges" });
  }
});

const autoBillingBody = z.object({ enabled: z.boolean() });

plansRouter.patch("/subscriptions/:id/auto-billing", async (req: Request, res: Response) => {
  try {
    const barbershopId = getBarbershopId(req);
    const { id } = req.params;
    const idParsed = z.string().uuid().safeParse(id);
    const parsed = autoBillingBody.safeParse(req.body);
    if (!idParsed.success || !parsed.success) {
      res.status(400).json({ error: "Invalid body", details: parsed.success ? undefined : parsed.error.flatten() });
      return;
    }
    const r = await pool.query(
      `UPDATE public.client_plan_subscriptions SET auto_billing = $3, updated_at = now()
       WHERE id = $1 AND barbershop_id = $2 AND status = 'active'
       RETURNING id`,
      [id, barbershopId, parsed.data.enabled]
    );
    if (!r.rows[0]) { res.status(404).json({ error: "Subscription not found or not active" }); return; }
    if (parsed.data.enabled) {
      res.json({ ok: true, auto_billing: true, queued: await ensureAutoBillingQueued(id) });
      return;
    }
    const cancelled = await cancelQueuedPlanBilling({
      barbershopId,
      subscriptionId: id,
      reason: AUTO_BILLING_OFF_REASON,
      automaticOnly: true,
    });
    res.json({ ok: true, auto_billing: false, cancelled });
  } catch (e) {
    console.error("[plans] auto-billing:", e);
    res.status(500).json({ error: "Failed to update automatic billing" });
  }
});

// ─── Charges (cobrança de plano) ──────────────────────────────────────────────

const chargesQuery = z.object({ status: z.enum(["open", "paid"]).optional().default("open") });

plansRouter.get("/charges", async (req: Request, res: Response) => {
  try {
    const barbershopId = getBarbershopId(req);
    const parsed = chargesQuery.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid query", details: parsed.error.flatten() });
      return;
    }
    const statuses = parsed.data.status === "paid" ? ["paid"] : ["pending", "sent"];
    const tz = await barbershopTimezone(barbershopId);
    const r = await pool.query(
      `SELECT ch.id, ch.subscription_id, ch.amount, ch.status, ch.due_date::text AS due_date,
              ch.sent_at, ch.paid_at, ch.paid_method,
              c.name AS client_name, c.phone AS client_phone,
              p.name AS plan_name, s.auto_billing,
              CASE
                WHEN ch.status = 'paid' THEN 'paid'
                WHEN ch.due_date < (now() AT TIME ZONE $3)::date THEN 'overdue'
                WHEN ch.due_date = (now() AT TIME ZONE $3)::date THEN 'due_today'
                ELSE 'upcoming'
              END AS situation,
              COALESCE(
                (SELECT json_agg(json_build_object('id', m.id, 'kind', m.payload_json->>'kind', 'run_after', m.run_after)
                                 ORDER BY m.run_after)
                 FROM public.scheduled_messages m
                 WHERE m.barbershop_id = ch.barbershop_id AND m.type = 'plan_billing' AND m.status = 'queued'
                   AND m.payload_json->>'charge_id' = ch.id::text),
                '[]'::json
              ) AS queued
       FROM public.plan_pix_charges ch
       JOIN public.client_plan_subscriptions s ON s.id = ch.subscription_id
       JOIN public.clients c ON c.id = s.client_id
       JOIN public.barbershop_plans p ON p.id = s.plan_id
       WHERE ch.barbershop_id = $1 AND ch.status = ANY($2::text[])
         AND (ch.status = 'paid' OR s.status = 'active')
       ORDER BY CASE WHEN ch.status = 'paid' THEN ch.paid_at END DESC NULLS LAST, ch.due_date ASC
       LIMIT 500`,
      [barbershopId, statuses, tz]
    );
    res.json(r.rows);
  } catch (e) {
    console.error("[plans] charges board:", e);
    res.status(500).json({ error: "Failed to list charges" });
  }
});

plansRouter.post("/charges/:id/send", async (req: Request, res: Response) => {
  try {
    const barbershopId = getBarbershopId(req);
    const idParsed = z.string().uuid().safeParse(req.params.id);
    if (!idParsed.success) { res.status(400).json({ error: "Invalid charge id" }); return; }
    const result = await enqueueManualCharge(barbershopId, idParsed.data);
    if (result.kind === "cap_reached") { res.status(429).json({ error: DAILY_CAP_REACHED_MESSAGE }); return; }
    if (result.kind === "not_open") { res.status(409).json({ error: result.reason }); return; }
    const tz = await barbershopTimezone(barbershopId);
    res.status(202).json({
      ok: true,
      run_after: result.runAfter.toISOString(),
      message: result.waitUntil ? dispatchWaitMessage(result.waitUntil, tz) : "Cobrança na fila de envio.",
    });
  } catch (e) {
    console.error("[plans] charge send:", e);
    res.status(500).json({ error: "Failed to queue charge" });
  }
});

const receiveBody = z.object({
  method: z.enum(["cash", "pix"]),
  paid_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

plansRouter.post("/charges/:id/receive", async (req: Request, res: Response) => {
  try {
    const barbershopId = getBarbershopId(req);
    const idParsed = z.string().uuid().safeParse(req.params.id);
    const parsed = receiveBody.safeParse(req.body);
    if (!idParsed.success || !parsed.success) {
      res.status(400).json({ error: "Invalid body", details: parsed.success ? undefined : parsed.error.flatten() });
      return;
    }
    const result = await recordPlanChargeReceipt({
      barbershopId,
      chargeId: idParsed.data,
      method: parsed.data.method,
      paidOn: parsed.data.paid_on,
    });
    if (result.kind === "not_open") { res.status(409).json({ error: result.reason }); return; }
    res.json({ ok: true });
  } catch (e) {
    console.error("[plans] charge receive:", e);
    res.status(500).json({ error: "Failed to record receipt" });
  }
});

// ─── Relatório do clube ───────────────────────────────────────────────────────

const reportQuery = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

/**
 * Período [from, to] no fuso da barbearia. Receita recorrente = soma dos planos das assinaturas
 * ativas, normalizada por mês (trimestral ÷ 3, anual ÷ 12). Vencida = em aberto há
 * PLAN_OVERDUE_SUSPEND_DAYS ou mais (benefício suspenso, ADR 0006).
 */
plansRouter.get("/report", async (req: Request, res: Response) => {
  const parsed = reportQuery.safeParse(req.query);
  if (!parsed.success || parsed.data.from > parsed.data.to) {
    res.status(400).json({ error: "Invalid query" });
    return;
  }
  const { from, to } = parsed.data;
  try {
    const barbershopId = getBarbershopId(req);
    const tz = await barbershopTimezone(barbershopId);
    const [subs, charges, usage] = await Promise.all([
      pool.query<{
        active: number;
        new_in_period: number;
        cancelled_in_period: number;
        mrr: string;
      }>(
        `SELECT
           count(*) FILTER (WHERE s.status = 'active')::int AS active,
           count(*) FILTER (WHERE (s.started_at AT TIME ZONE $4)::date BETWEEN $2::date AND $3::date)::int AS new_in_period,
           count(*) FILTER (WHERE s.status = 'cancelled'
                              AND (s.cancelled_at AT TIME ZONE $4)::date BETWEEN $2::date AND $3::date)::int AS cancelled_in_period,
           COALESCE(sum(CASE WHEN s.status = 'active' THEN
             p.price / CASE p.billing_cycle WHEN 'quarterly' THEN 3 WHEN 'yearly' THEN 12 ELSE 1 END
           END), 0)::text AS mrr
         FROM public.client_plan_subscriptions s
         JOIN public.barbershop_plans p ON p.id = s.plan_id
         WHERE s.barbershop_id = $1`,
        [barbershopId, from, to, tz],
      ),
      pool.query<{ open_count: number; open_amount: string; overdue_count: number; overdue_amount: string }>(
        `SELECT
           count(*)::int AS open_count,
           COALESCE(sum(ch.amount), 0)::text AS open_amount,
           count(*) FILTER (WHERE ch.due_date <= (now() AT TIME ZONE $2)::date - $3::int)::int AS overdue_count,
           COALESCE(sum(ch.amount) FILTER (WHERE ch.due_date <= (now() AT TIME ZONE $2)::date - $3::int), 0)::text AS overdue_amount
         FROM public.plan_pix_charges ch
         JOIN public.client_plan_subscriptions s ON s.id = ch.subscription_id
         WHERE ch.barbershop_id = $1 AND ch.status = ANY($4::text[]) AND s.status = 'active'`,
        [barbershopId, tz, PLAN_OVERDUE_SUSPEND_DAYS, [...OPEN_PLAN_CHARGE_STATUSES]],
      ),
      pool.query<{
        plan_id: string;
        plan_name: string;
        active_subscribers: number;
        covered_services: number;
        covered_list_value: string;
        covered_commission: string;
      }>(
        `SELECT p.id AS plan_id, p.name AS plan_name,
                (SELECT count(*)::int FROM public.client_plan_subscriptions cs
                  WHERE cs.plan_id = p.id AND cs.status = 'active') AS active_subscribers,
                COALESCE(u.covered_services, 0)::int AS covered_services,
                COALESCE(u.covered_list_value, 0)::text AS covered_list_value,
                COALESCE(u.covered_commission, 0)::text AS covered_commission
         FROM public.barbershop_plans p
         LEFT JOIN LATERAL (
           SELECT count(*) AS covered_services,
                  sum(aps.list_price) AS covered_list_value,
                  sum(aps.list_price * COALESCE(b.commission_percentage, 40) / 100) AS covered_commission
           FROM public.client_plan_subscriptions s
           JOIN public.appointment_services aps ON aps.plan_subscription_id = s.id AND aps.covered_by_plan
           JOIN public.appointments a ON a.id = aps.appointment_id
           LEFT JOIN public.barbers b ON b.id = a.barber_id
           WHERE s.plan_id = p.id AND a.status <> 'cancelled'
             AND a.scheduled_date BETWEEN $2::date AND $3::date
         ) u ON true
         WHERE p.barbershop_id = $1
         ORDER BY p.is_active DESC, p.name`,
        [barbershopId, from, to],
      ),
    ]);
    const s = subs.rows[0]!;
    const c = charges.rows[0]!;
    res.json({
      from,
      to,
      subscribers: { active: s.active, new_in_period: s.new_in_period, cancelled_in_period: s.cancelled_in_period },
      monthly_recurring_revenue: Number(s.mrr),
      charges: {
        open_count: c.open_count,
        open_amount: Number(c.open_amount),
        overdue_count: c.overdue_count,
        overdue_amount: Number(c.overdue_amount),
        overdue_after_days: PLAN_OVERDUE_SUSPEND_DAYS,
      },
      plans: usage.rows.map((u) => ({
        plan_id: u.plan_id,
        plan_name: u.plan_name,
        active_subscribers: u.active_subscribers,
        covered_services: u.covered_services,
        covered_list_value: Number(u.covered_list_value),
        covered_commission: Number(u.covered_commission),
        avg_covered_per_subscriber:
          u.active_subscribers > 0 ? Math.round((u.covered_services / u.active_subscribers) * 10) / 10 : 0,
      })),
    });
  } catch (e) {
    console.error("[plans] report:", e);
    res.status(500).json({ error: "Failed to build plan report" });
  }
});

/** Saldo do plano do cliente no ciclo atual (drawer do cliente). */
plansRouter.get("/clients/:clientId/balance", async (req: Request, res: Response) => {
  const idParsed = z.string().uuid().safeParse(req.params.clientId);
  if (!idParsed.success) {
    res.status(400).json({ error: "Invalid client id" });
    return;
  }
  try {
    const barbershopId = getBarbershopId(req);
    if (!(await requireTenantRefs(res, barbershopId, { clients: [idParsed.data] }))) return;
    res.json(await planBalanceForClient(pool, barbershopId, idParsed.data));
  } catch (e) {
    console.error("[plans] client balance:", e);
    res.status(500).json({ error: "Failed to load plan balance" });
  }
});

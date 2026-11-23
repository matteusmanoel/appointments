/**
 * Uso do plano na agenda (ADR 0006). Dona única da regra: quem cria ou remarca um agendamento
 * chama applyPlanCoverage; quem só mostra (resumo da IA, painel) chama previewPlanCoverage.
 * Ninguém recalcula cobertura por conta própria.
 *
 * Cobertura: o item é coberto quando o cliente tem assinatura ativa, iniciada até a data do
 * atendimento, cujo plano lista o serviço, com saldo no ciclo da data, e sem cobrança em aberto
 * há PLAN_OVERDUE_SUSPEND_DAYS ou mais. A suspensão é derivada: o status da assinatura não muda.
 */
import type { PoolClient } from "pg";

export type Queryable = Pick<PoolClient, "query">;
export type BillingCycle = "monthly" | "quarterly" | "yearly";

export const PLAN_OVERDUE_SUSPEND_DAYS = 10;

/**
 * Cobranças em aberto: as mesmas que o painel lista em Cobranças (onde o operador dá baixa).
 * Só suspende o que o operador consegue ver e resolver.
 */
export const OPEN_PLAN_CHARGE_STATUSES = ["pending", "sent"] as const;

export type CoverageReason =
  | "covered"
  | "no_plan"
  | "service_not_in_plan"
  | "quota_exhausted"
  | "suspended_overdue";

export type PlanItemFact = { service_id: string; quantity_per_cycle: number | null };

export type SubscriptionFact = {
  subscription_id: string;
  plan_name: string;
  billing_cycle: BillingCycle;
  /** yyyy-MM-dd */
  next_billing_date: string;
  /** yyyy-MM-dd: dia em que a assinatura começou (fuso da barbearia). */
  started_on: string;
  /** yyyy-MM-dd: vencimento mais antigo ainda em aberto, ou null. */
  oldest_open_due_date: string | null;
  items: PlanItemFact[];
};

export type CoverageItemInput = { service_id: string; list_price: number };

export type CoverageItemResult = {
  service_id: string;
  list_price: number;
  /** Preço cobrado: 0 quando coberto. */
  price: number;
  covered: boolean;
  reason: CoverageReason;
  plan_subscription_id: string | null;
  plan_name: string | null;
  /** Saldo do serviço no ciclo depois deste item; null = ilimitado ou não se aplica. */
  remaining_after: number | null;
};

const CYCLE_MONTHS: Record<BillingCycle, number> = { monthly: 1, quarterly: 3, yearly: 12 };

function parseIso(d: string): { y: number; m: number; day: number } {
  const [y, m, day] = d.slice(0, 10).split("-").map((n) => parseInt(n, 10));
  return { y: y!, m: m!, day: day! };
}

function toIso(y: number, m: number, day: number): string {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Soma meses mantendo o dia; dia além do fim do mês vira o último dia (billing_day vai até 28). */
export function addMonthsIso(date: string, months: number): string {
  const { y, m, day } = parseIso(date);
  const idx = y * 12 + (m - 1) + months;
  const ny = Math.floor(idx / 12);
  const nm = (idx % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return toIso(ny, nm, Math.min(day, last));
}

export function daysBetween(fromIso: string, toIsoDate: string): number {
  const a = parseIso(fromIso);
  const b = parseIso(toIsoDate);
  return Math.round((Date.UTC(b.y, b.m - 1, b.day) - Date.UTC(a.y, a.m - 1, a.day)) / 86_400_000);
}

/**
 * Ciclo de uso que contém `date`: [start, end). As fronteiras são os vencimentos
 * (next_billing_date ± n ciclos). O ciclo começa no vencimento que o paga.
 */
export function cycleWindow(
  nextBillingDate: string,
  cycle: BillingCycle,
  date: string,
): { start: string; end: string } {
  const step = CYCLE_MONTHS[cycle];
  let end = nextBillingDate.slice(0, 10);
  // Avança até o fim ficar depois da data; recua enquanto o início ainda estiver depois dela.
  for (let i = 0; i < 1200 && end <= date; i++) end = addMonthsIso(end, step);
  let start = addMonthsIso(end, -step);
  for (let i = 0; i < 1200 && start > date; i++) {
    end = start;
    start = addMonthsIso(end, -step);
  }
  return { start, end };
}

export function isSuspendedOverdue(sub: Pick<SubscriptionFact, "oldest_open_due_date">, today: string): boolean {
  if (!sub.oldest_open_due_date) return false;
  return daysBetween(sub.oldest_open_due_date, today) >= PLAN_OVERDUE_SUSPEND_DAYS;
}

/**
 * Decide a cobertura de cada item, em ordem. Pura: `usedInCycle` informa quantos itens do serviço
 * já estão cobertos por aquela assinatura no ciclo da data (sem contar este agendamento).
 */
export function allocateCoverage(params: {
  date: string;
  today: string;
  items: CoverageItemInput[];
  subscriptions: SubscriptionFact[];
  usedInCycle: (subscriptionId: string, serviceId: string) => number;
}): CoverageItemResult[] {
  const consumed = new Map<string, number>();
  const live = params.subscriptions.filter((s) => s.started_on <= params.date);
  return params.items.map((item) => {
    const base = {
      service_id: item.service_id,
      list_price: item.list_price,
      price: item.list_price,
      covered: false,
      plan_subscription_id: null,
      plan_name: null,
      remaining_after: null,
    };
    if (live.length === 0) return { ...base, reason: "no_plan" as const };
    const offering = live.filter((s) => s.items.some((i) => i.service_id === item.service_id));
    if (offering.length === 0) return { ...base, reason: "service_not_in_plan" as const };
    let firstBlocked: { reason: CoverageReason; sub: SubscriptionFact } | null = null;
    for (const sub of offering) {
      if (isSuspendedOverdue(sub, params.today)) {
        firstBlocked ??= { reason: "suspended_overdue", sub };
        continue;
      }
      const planItem = sub.items.find((i) => i.service_id === item.service_id)!;
      const key = `${sub.subscription_id}:${item.service_id}`;
      const already = consumed.get(key) ?? 0;
      if (planItem.quantity_per_cycle == null) {
        consumed.set(key, already + 1);
        return {
          ...base,
          price: 0,
          covered: true,
          reason: "covered" as const,
          plan_subscription_id: sub.subscription_id,
          plan_name: sub.plan_name,
        };
      }
      const used = params.usedInCycle(sub.subscription_id, item.service_id) + already;
      if (used < planItem.quantity_per_cycle) {
        consumed.set(key, already + 1);
        return {
          ...base,
          price: 0,
          covered: true,
          reason: "covered" as const,
          plan_subscription_id: sub.subscription_id,
          plan_name: sub.plan_name,
          remaining_after: planItem.quantity_per_cycle - used - 1,
        };
      }
      firstBlocked ??= { reason: "quota_exhausted", sub };
    }
    return {
      ...base,
      reason: firstBlocked!.reason,
      plan_name: firstBlocked!.sub.plan_name,
    };
  });
}

// ─── Banco ────────────────────────────────────────────────────────────────────

async function shopToday(db: Queryable, barbershopId: string): Promise<string> {
  const r = await db.query<{ today: string }>(
    `SELECT to_char((now() AT TIME ZONE COALESCE(
        (SELECT NULLIF(trim(timezone), '') FROM public.barbershop_ai_settings WHERE barbershop_id = $1),
        'America/Sao_Paulo'))::date, 'YYYY-MM-DD') AS today`,
    [barbershopId],
  );
  return r.rows[0]!.today;
}

export async function loadSubscriptionFacts(
  db: Queryable,
  barbershopId: string,
  clientId: string,
): Promise<SubscriptionFact[]> {
  const r = await db.query<{
    subscription_id: string;
    plan_name: string;
    billing_cycle: BillingCycle;
    next_billing_date: string;
    started_on: string;
    oldest_open_due_date: string | null;
    items: PlanItemFact[] | null;
  }>(
    `SELECT s.id AS subscription_id, p.name AS plan_name, p.billing_cycle,
            to_char(s.next_billing_date, 'YYYY-MM-DD') AS next_billing_date,
            to_char((s.started_at AT TIME ZONE COALESCE(NULLIF(trim(ais.timezone), ''), 'America/Sao_Paulo'))::date,
                    'YYYY-MM-DD') AS started_on,
            (SELECT to_char(min(ch.due_date), 'YYYY-MM-DD') FROM public.plan_pix_charges ch
              WHERE ch.subscription_id = s.id AND ch.status = ANY($3::text[])) AS oldest_open_due_date,
            (SELECT json_agg(json_build_object('service_id', i.service_id, 'quantity_per_cycle', i.quantity_per_cycle))
               FROM public.barbershop_plan_items i WHERE i.plan_id = p.id) AS items
     FROM public.client_plan_subscriptions s
     JOIN public.barbershop_plans p ON p.id = s.plan_id AND p.barbershop_id = s.barbershop_id
     LEFT JOIN public.barbershop_ai_settings ais ON ais.barbershop_id = s.barbershop_id
     WHERE s.barbershop_id = $1 AND s.client_id = $2 AND s.status = 'active'
     ORDER BY s.started_at ASC, s.id ASC`,
    [barbershopId, clientId, [...OPEN_PLAN_CHARGE_STATUSES]],
  );
  return r.rows.map((row) => ({ ...row, items: row.items ?? [] }));
}

async function usedCounts(
  db: Queryable,
  subs: SubscriptionFact[],
  date: string,
  excludeAppointmentId: string | null,
): Promise<(subscriptionId: string, serviceId: string) => number> {
  const counts = new Map<string, number>();
  for (const sub of subs) {
    const { start, end } = cycleWindow(sub.next_billing_date, sub.billing_cycle, date);
    // Cancelado devolve a cota; falta (no_show) consome.
    const r = await db.query<{ service_id: string; n: string }>(
      `SELECT aps.service_id, count(*)::text AS n
       FROM public.appointment_services aps
       JOIN public.appointments a ON a.id = aps.appointment_id
       WHERE aps.plan_subscription_id = $1 AND aps.covered_by_plan
         AND a.status <> 'cancelled'
         AND a.scheduled_date >= $2::date AND a.scheduled_date < $3::date
         AND ($4::uuid IS NULL OR a.id <> $4::uuid)
       GROUP BY aps.service_id`,
      [sub.subscription_id, start, end, excludeAppointmentId],
    );
    for (const row of r.rows) counts.set(`${sub.subscription_id}:${row.service_id}`, Number(row.n));
  }
  return (subId, serviceId) => counts.get(`${subId}:${serviceId}`) ?? 0;
}

/** Cobertura sem gravar nada: para o resumo da IA e para o painel antes de salvar. */
export async function previewPlanCoverage(
  db: Queryable,
  params: {
    barbershopId: string;
    clientId: string;
    date: string;
    items: CoverageItemInput[];
    excludeAppointmentId?: string | null;
    today?: string;
  },
): Promise<CoverageItemResult[]> {
  const subs = await loadSubscriptionFacts(db, params.barbershopId, params.clientId);
  const today = params.today ?? (await shopToday(db, params.barbershopId));
  const usedInCycle = subs.length
    ? await usedCounts(db, subs, params.date, params.excludeAppointmentId ?? null)
    : () => 0;
  return allocateCoverage({ date: params.date, today, items: params.items, subscriptions: subs, usedInCycle });
}

/**
 * Recalcula a cobertura de um agendamento já gravado e atualiza itens, preço e comissão.
 * Chamar dentro da transação que cria ou remarca (o lock por cliente vale até o COMMIT). Itens sem plano antes e depois: nada muda
 * (a comissão de quem não é assinante segue como foi gravada).
 * Comissão: percentual do barbeiro sobre o preço de tabela, coberto ou não.
 */
export async function applyPlanCoverage(
  db: Queryable,
  appointmentId: string,
  opts?: {
    today?: string;
    /**
     * false: só mantém ou tira cobertura que o agendamento já tinha. Para canais que não provam quem é o
     * cliente (link público): quem criou sem plano não ganha plano remarcando.
     */
    allowNewCoverage?: boolean;
  },
): Promise<CoverageItemResult[] | null> {
  const a = await db.query<{
    barbershop_id: string;
    client_id: string;
    scheduled_date: string;
    status: string;
    commission_percentage: string | null;
  }>(
    `SELECT a.barbershop_id, a.client_id, to_char(a.scheduled_date, 'YYYY-MM-DD') AS scheduled_date, a.status,
            b.commission_percentage::text AS commission_percentage
     FROM public.appointments a
     LEFT JOIN public.barbers b ON b.id = a.barber_id
     WHERE a.id = $1`,
    [appointmentId],
  );
  const appt = a.rows[0];
  if (!appt || appt.status === "cancelled") return null;
  // Serializa a cota por cliente até o fim da transação: dois agendamentos simultâneos
  // (barbeiros diferentes, locks de dia diferentes) não usam a mesma última unidade.
  await db.query(`SELECT pg_advisory_xact_lock(hashtextextended('plan-coverage:' || $1::text, 0))`, [appt.client_id]);
  const items = await db.query<{
    id: string;
    service_id: string;
    price: string;
    list_price: string | null;
    covered_by_plan: boolean;
  }>(
    `SELECT id, service_id, price::text, list_price::text, covered_by_plan
     FROM public.appointment_services WHERE appointment_id = $1 ORDER BY position ASC`,
    [appointmentId],
  );
  if (items.rows.length === 0) return null;
  const wasCovered = items.rows.some((row) => row.covered_by_plan);
  if (opts?.allowNewCoverage === false && !wasCovered) return null;
  const inputs = items.rows.map((row) => ({
    service_id: row.service_id,
    list_price: Number(row.list_price ?? row.price),
  }));
  const results = await previewPlanCoverage(db, {
    barbershopId: appt.barbershop_id,
    clientId: appt.client_id,
    date: appt.scheduled_date,
    items: inputs,
    excludeAppointmentId: appointmentId,
    today: opts?.today,
  });
  const isCovered = results.some((r) => r.covered);
  if (!wasCovered && !isCovered) {
    await db.query(
      `UPDATE public.appointment_services SET list_price = price WHERE appointment_id = $1 AND list_price IS NULL`,
      [appointmentId],
    );
    return results;
  }
  for (let i = 0; i < items.rows.length; i++) {
    const row = items.rows[i]!;
    const res = results[i]!;
    await db.query(
      `UPDATE public.appointment_services
       SET price = $2, list_price = $3, covered_by_plan = $4, plan_subscription_id = $5
       WHERE id = $1`,
      [row.id, res.price, res.list_price, res.covered, res.plan_subscription_id],
    );
  }
  const charged = results.reduce((s, r) => s + r.price, 0);
  const listTotal = results.reduce((s, r) => s + r.list_price, 0);
  const pct = appt.commission_percentage != null ? Number(appt.commission_percentage) : 40;
  await db.query(
    `UPDATE public.appointments SET price = $2, commission_amount = $3, updated_at = now() WHERE id = $1`,
    [appointmentId, round2(charged), round2(listTotal * (pct / 100))],
  );
  return results;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Fatos de cobertura em um resumo: total cobrado, total de tabela e o que dizer ao cliente. */
export function summarizeCoverage(results: CoverageItemResult[]): {
  charged: number;
  listTotal: number;
  anyCovered: boolean;
  blockedReason: CoverageReason | null;
  planName: string | null;
} {
  const charged = round2(results.reduce((s, r) => s + r.price, 0));
  const listTotal = round2(results.reduce((s, r) => s + r.list_price, 0));
  const anyCovered = results.some((r) => r.covered);
  const blocked = results.find((r) => r.reason === "suspended_overdue" || r.reason === "quota_exhausted");
  const planName = results.find((r) => r.plan_name)?.plan_name ?? null;
  return { charged, listTotal, anyCovered, blockedReason: blocked?.reason ?? null, planName };
}

/**
 * Texto de ação fixo sobre o plano, para ir junto do valor no resumo. Sai só do fato decidido
 * por allocateCoverage; null quando não há nada de plano a dizer.
 */
export function composePlanCoverageLine(results: CoverageItemResult[], serviceNames: Map<string, string>): string | null {
  const s = summarizeCoverage(results);
  if (s.anyCovered) {
    const covered = results.filter((r) => r.covered);
    const counted = covered.filter((r) => r.remaining_after != null);
    const name = s.planName ? `plano ${s.planName}` : "seu plano";
    if (counted.length === 0) return `Coberto pelo ${name}.`;
    const last = new Map<string, number>();
    for (const r of counted) last.set(r.service_id, r.remaining_after!);
    const parts = [...last.entries()].map(([sid, left]) => {
      const svc = serviceNames.get(sid) ?? "serviço";
      return left === 0 ? `${svc}: este foi o último do ciclo` : `${svc}: resta${left > 1 ? "m" : ""} ${left} no ciclo`;
    });
    return `Coberto pelo ${name} (${parts.join("; ")}).`;
  }
  if (s.blockedReason === "suspended_overdue") {
    return `Seu plano está com a mensalidade em aberto, então este horário sai pelo valor normal.`;
  }
  if (s.blockedReason === "quota_exhausted") {
    return `Você já usou o que o plano cobre neste ciclo, então este horário sai pelo valor normal.`;
  }
  return null;
}

export type PlanBalance = {
  subscription_id: string;
  plan_name: string;
  cycle_start: string;
  cycle_end: string;
  suspended_overdue: boolean;
  oldest_open_due_date: string | null;
  items: Array<{ service_id: string; service_name: string; quantity_per_cycle: number | null; used: number; remaining: number | null }>;
};

/** Saldo de cada assinatura ativa do cliente no ciclo de hoje (painel). */
export async function planBalanceForClient(
  db: Queryable,
  barbershopId: string,
  clientId: string,
): Promise<PlanBalance[]> {
  const subs = await loadSubscriptionFacts(db, barbershopId, clientId);
  if (subs.length === 0) return [];
  const today = await shopToday(db, barbershopId);
  const used = await usedCounts(db, subs, today, null);
  const serviceIds = [...new Set(subs.flatMap((s) => s.items.map((i) => i.service_id)))];
  const names = await db.query<{ id: string; name: string }>(
    `SELECT id, name FROM public.services WHERE id = ANY($1::uuid[]) AND barbershop_id = $2`,
    [serviceIds, barbershopId],
  );
  const nameOf = new Map(names.rows.map((r) => [r.id, r.name]));
  return subs.map((sub) => {
    const { start, end } = cycleWindow(sub.next_billing_date, sub.billing_cycle, today);
    return {
      subscription_id: sub.subscription_id,
      plan_name: sub.plan_name,
      cycle_start: start,
      cycle_end: end,
      suspended_overdue: isSuspendedOverdue(sub, today),
      oldest_open_due_date: sub.oldest_open_due_date,
      items: sub.items.map((i) => {
        const n = used(sub.subscription_id, i.service_id);
        return {
          service_id: i.service_id,
          service_name: nameOf.get(i.service_id) ?? "Serviço",
          quantity_per_cycle: i.quantity_per_cycle,
          used: n,
          remaining: i.quantity_per_cycle == null ? null : Math.max(0, i.quantity_per_cycle - n),
        };
      }),
    };
  });
}

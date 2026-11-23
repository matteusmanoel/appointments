import { describe, it, expect } from "vitest";
import {
  addMonthsIso,
  allocateCoverage,
  composePlanCoverageLine,
  cycleWindow,
  isSuspendedOverdue,
  type SubscriptionFact,
} from "../agenda/plan-coverage.js";

const CORTE = "00000000-0000-4000-8000-000000000001";
const BARBA = "00000000-0000-4000-8000-000000000002";
const SOBRANCELHA = "00000000-0000-4000-8000-000000000003";

function sub(over: Partial<SubscriptionFact> = {}): SubscriptionFact {
  return {
    subscription_id: "sub-1",
    plan_name: "Premium",
    billing_cycle: "monthly",
    next_billing_date: "2026-12-05",
    started_on: "2026-10-01",
    oldest_open_due_date: null,
    items: [
      { service_id: CORTE, quantity_per_cycle: 2 },
      { service_id: BARBA, quantity_per_cycle: null },
    ],
    ...over,
  };
}

const none = () => 0;

describe("addMonthsIso", () => {
  it("mantém o dia e ajusta o fim do mês", () => {
    expect(addMonthsIso("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonthsIso("2026-12-05", 1)).toBe("2027-01-05");
    expect(addMonthsIso("2026-01-05", -1)).toBe("2025-12-05");
  });
});

describe("cycleWindow", () => {
  it("ciclo atual termina no próximo vencimento", () => {
    expect(cycleWindow("2026-12-05", "monthly", "2026-11-22")).toEqual({ start: "2026-11-05", end: "2026-12-05" });
  });
  it("data no próprio vencimento já é o ciclo seguinte", () => {
    expect(cycleWindow("2026-12-05", "monthly", "2026-12-05")).toEqual({ start: "2026-12-05", end: "2027-01-05" });
  });
  it("datas futuras e passadas andam ciclos inteiros", () => {
    expect(cycleWindow("2026-12-05", "monthly", "2027-02-10")).toEqual({ start: "2027-02-05", end: "2027-03-05" });
    expect(cycleWindow("2026-12-05", "monthly", "2026-09-04")).toEqual({ start: "2026-08-05", end: "2026-09-05" });
  });
  it("trimestral", () => {
    expect(cycleWindow("2027-01-10", "quarterly", "2026-11-22")).toEqual({ start: "2026-10-10", end: "2027-01-10" });
  });
});

describe("isSuspendedOverdue", () => {
  it("suspende a partir do 10º dia em aberto", () => {
    expect(isSuspendedOverdue({ oldest_open_due_date: "2026-11-05" }, "2026-11-14")).toBe(false);
    expect(isSuspendedOverdue({ oldest_open_due_date: "2026-11-05" }, "2026-11-15")).toBe(true);
    expect(isSuspendedOverdue({ oldest_open_due_date: null }, "2027-11-15")).toBe(false);
  });
});

describe("allocateCoverage", () => {
  const base = { date: "2026-11-22", today: "2026-11-22" };

  it("sem assinatura: preço cheio", () => {
    const [r] = allocateCoverage({ ...base, items: [{ service_id: CORTE, list_price: 50 }], subscriptions: [], usedInCycle: none });
    expect(r).toMatchObject({ covered: false, reason: "no_plan", price: 50 });
  });

  it("serviço fora do plano", () => {
    const [r] = allocateCoverage({
      ...base,
      items: [{ service_id: SOBRANCELHA, list_price: 20 }],
      subscriptions: [sub()],
      usedInCycle: none,
    });
    expect(r).toMatchObject({ covered: false, reason: "service_not_in_plan", price: 20, plan_name: null });
  });

  it("cobre com saldo e informa o que resta", () => {
    const [r] = allocateCoverage({
      ...base,
      items: [{ service_id: CORTE, list_price: 50 }],
      subscriptions: [sub()],
      usedInCycle: () => 0,
    });
    expect(r).toMatchObject({ covered: true, price: 0, list_price: 50, remaining_after: 1, plan_subscription_id: "sub-1" });
  });

  it("cota esgotada no ciclo", () => {
    const [r] = allocateCoverage({
      ...base,
      items: [{ service_id: CORTE, list_price: 50 }],
      subscriptions: [sub()],
      usedInCycle: () => 2,
    });
    expect(r).toMatchObject({ covered: false, reason: "quota_exhausted", price: 50, plan_name: "Premium" });
  });

  it("itens repetidos no mesmo agendamento consomem a cota em ordem", () => {
    const rs = allocateCoverage({
      ...base,
      items: [
        { service_id: CORTE, list_price: 50 },
        { service_id: CORTE, list_price: 50 },
      ],
      subscriptions: [sub()],
      usedInCycle: () => 1,
    });
    expect(rs.map((r) => r.covered)).toEqual([true, false]);
    expect(rs[0]!.remaining_after).toBe(0);
  });

  it("ilimitado não tem saldo", () => {
    const [r] = allocateCoverage({
      ...base,
      items: [{ service_id: BARBA, list_price: 35 }],
      subscriptions: [sub()],
      usedInCycle: () => 99,
    });
    expect(r).toMatchObject({ covered: true, price: 0, remaining_after: null });
  });

  it("mensalidade em aberto há 10 dias suspende", () => {
    const [r] = allocateCoverage({
      ...base,
      items: [{ service_id: BARBA, list_price: 35 }],
      subscriptions: [sub({ oldest_open_due_date: "2026-11-05" })],
      usedInCycle: none,
    });
    expect(r).toMatchObject({ covered: false, reason: "suspended_overdue", price: 35 });
  });

  it("atendimento antes do início da assinatura não é coberto", () => {
    const [r] = allocateCoverage({
      ...base,
      date: "2026-09-30",
      items: [{ service_id: CORTE, list_price: 50 }],
      subscriptions: [sub()],
      usedInCycle: none,
    });
    expect(r).toMatchObject({ covered: false, reason: "no_plan" });
  });

  it("segunda assinatura cobre quando a primeira esgotou", () => {
    const second = sub({ subscription_id: "sub-2", plan_name: "Básico", items: [{ service_id: CORTE, quantity_per_cycle: 1 }] });
    const [r] = allocateCoverage({
      ...base,
      items: [{ service_id: CORTE, list_price: 50 }],
      subscriptions: [sub(), second],
      usedInCycle: (id) => (id === "sub-1" ? 2 : 0),
    });
    expect(r).toMatchObject({ covered: true, plan_subscription_id: "sub-2", remaining_after: 0 });
  });
});

describe("composePlanCoverageLine", () => {
  const names = new Map([
    [CORTE, "Corte"],
    [BARBA, "Barba"],
  ]);
  const base = { date: "2026-11-22", today: "2026-11-22" };

  it("coberto com saldo", () => {
    const rs = allocateCoverage({ ...base, items: [{ service_id: CORTE, list_price: 50 }], subscriptions: [sub()], usedInCycle: none });
    expect(composePlanCoverageLine(rs, names)).toBe("Coberto pelo plano Premium (Corte: resta 1 no ciclo).");
  });
  it("último do ciclo", () => {
    const rs = allocateCoverage({ ...base, items: [{ service_id: CORTE, list_price: 50 }], subscriptions: [sub()], usedInCycle: () => 1 });
    expect(composePlanCoverageLine(rs, names)).toBe("Coberto pelo plano Premium (Corte: este foi o último do ciclo).");
  });
  it("ilimitado", () => {
    const rs = allocateCoverage({ ...base, items: [{ service_id: BARBA, list_price: 35 }], subscriptions: [sub()], usedInCycle: none });
    expect(composePlanCoverageLine(rs, names)).toBe("Coberto pelo plano Premium.");
  });
  it("suspenso e esgotado têm frase própria; sem plano, nada", () => {
    const suspended = allocateCoverage({
      ...base,
      items: [{ service_id: CORTE, list_price: 50 }],
      subscriptions: [sub({ oldest_open_due_date: "2026-11-01" })],
      usedInCycle: none,
    });
    expect(composePlanCoverageLine(suspended, names)).toMatch(/mensalidade em aberto/);
    const exhausted = allocateCoverage({ ...base, items: [{ service_id: CORTE, list_price: 50 }], subscriptions: [sub()], usedInCycle: () => 2 });
    expect(composePlanCoverageLine(exhausted, names)).toMatch(/já usou/);
    const nothing = allocateCoverage({ ...base, items: [{ service_id: CORTE, list_price: 50 }], subscriptions: [], usedInCycle: none });
    expect(composePlanCoverageLine(nothing, names)).toBeNull();
  });
});

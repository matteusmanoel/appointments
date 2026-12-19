import { describe, it, expect } from "vitest";
import type { LoyaltyGrant, LoyaltyReward } from "@/lib/api";
import {
  affordableRewards,
  benefitLabel,
  benefitSummary,
  computeExpiresAt,
  countGrantsByStatus,
  filterGrants,
  getExpiryInfo,
  matchesSearch,
  nextReward,
} from "./rewardUtils";

const NOW = new Date(2026, 11, 19, 10, 0, 0); // 19/12/2026 local

const reward = (over: Partial<LoyaltyReward>): LoyaltyReward => ({
  id: "r",
  barbershop_id: "b",
  name: "Prêmio",
  description: null,
  points_required: 100,
  reward_type: "custom",
  discount_value: null,
  service_id: null,
  service_name: null,
  active: true,
  created_at: "",
  updated_at: "",
  total_grants: 0,
  available_grants: 0,
  redeemed_grants: 0,
  ...over,
});

const grant = (over: Partial<LoyaltyGrant>): LoyaltyGrant => ({
  id: "g",
  barbershop_id: "b",
  client_id: "c",
  client_name: "João Álvares",
  client_phone: "(45) 99999-1234",
  reward_id: null,
  reward_name: "Corte grátis",
  reward_type: "service_free",
  discount_value: null,
  service_id: null,
  service_name: null,
  points_spent: 0,
  status: "available",
  source: "manual",
  notes: null,
  granted_by: null,
  granted_at: "2026-12-01T12:00:00.000Z",
  redeemed_at: null,
  expires_at: null,
  ...over,
});

describe("benefitLabel", () => {
  it("formata cada tipo", () => {
    expect(benefitLabel({ reward_type: "service_free", discount_value: null })).toBe("Serviço grátis");
    expect(benefitLabel({ reward_type: "discount_percent", discount_value: 20 })).toBe("20% OFF");
    expect(benefitLabel({ reward_type: "discount_fixed", discount_value: 15 }).replace(/\s/g, " ")).toBe("R$ 15,00 OFF");
    expect(benefitLabel({ reward_type: "custom", discount_value: null })).toBe("Personalizado");
  });

  it("inclui o serviço no resumo", () => {
    expect(benefitSummary({ reward_type: "service_free", discount_value: null, service_name: "Barba" })).toBe(
      "Serviço grátis · Barba",
    );
  });
});

describe("getExpiryInfo", () => {
  it("sem validade", () => {
    expect(getExpiryInfo({ status: "available", expires_at: null }, NOW)).toMatchObject({ label: "Sem validade", tone: "none" });
  });

  it("vence hoje e em até 7 dias é alerta", () => {
    const today = new Date(2026, 11, 19, 23, 59).toISOString();
    expect(getExpiryInfo({ status: "available", expires_at: today }, NOW)).toMatchObject({ label: "Vence hoje", tone: "warning" });
    const in7 = new Date(2026, 11, 26, 23, 59).toISOString();
    expect(getExpiryInfo({ status: "available", expires_at: in7 }, NOW)).toMatchObject({ label: "Vence em 7 dias", tone: "warning" });
  });

  it("mais de 7 dias não é alerta", () => {
    const in8 = new Date(2026, 11, 27, 23, 59).toISOString();
    expect(getExpiryInfo({ status: "available", expires_at: in8 }, NOW)).toMatchObject({ label: "Vence em 8 dias", tone: "ok" });
  });

  it("não alerta para prêmios já resgatados", () => {
    const in2 = new Date(2026, 11, 21, 23, 59).toISOString();
    expect(getExpiryInfo({ status: "redeemed", expires_at: in2 }, NOW).tone).toBe("none");
  });
});

describe("busca", () => {
  it("ignora acentos e caixa", () => {
    expect(matchesSearch("joao alvares", "João Álvares")).toBe(true);
    expect(matchesSearch("ALVARES", "João Álvares")).toBe(true);
    expect(matchesSearch("maria", "João Álvares")).toBe(false);
  });

  it("busca telefone por dígitos", () => {
    expect(matchesSearch("99999", "João", "(45) 99999-1234")).toBe(true);
  });

  it("filtra prêmios por status e texto", () => {
    const list = [grant({ id: "1" }), grant({ id: "2", status: "redeemed", client_name: "Maria" })];
    expect(filterGrants(list, "available", "").map((g) => g.id)).toEqual(["1"]);
    expect(filterGrants(list, "all", "maria").map((g) => g.id)).toEqual(["2"]);
  });

  it("conta por status", () => {
    const list = [grant({}), grant({}), grant({ status: "canceled" })];
    expect(countGrantsByStatus(list)).toEqual({ all: 3, available: 2, redeemed: 0, expired: 0, canceled: 1 });
  });
});

describe("prêmios ao alcance", () => {
  const catalog = [
    reward({ id: "a", points_required: 50 }),
    reward({ id: "b", points_required: 100 }),
    reward({ id: "c", points_required: 300 }),
    reward({ id: "d", points_required: null }),
    reward({ id: "e", points_required: 10, active: false }),
  ];

  it("conta somente ativos com custo em pontos cobertos pelo saldo", () => {
    expect(affordableRewards(120, catalog).map((r) => r.id)).toEqual(["a", "b"]);
    expect(affordableRewards(0, catalog)).toEqual([]);
  });

  it("encontra o próximo prêmio mais barato fora do alcance", () => {
    expect(nextReward(120, catalog)?.id).toBe("c");
    expect(nextReward(500, catalog)).toBeNull();
  });
});

describe("computeExpiresAt", () => {
  it("calcula datas locais", () => {
    expect(computeExpiresAt("none", "", NOW)).toBeNull();
    expect(computeExpiresAt("15", "", NOW)).toBe("2027-01-03");
    expect(computeExpiresAt("custom", "2027-02-01", NOW)).toBe("2027-02-01");
  });
});

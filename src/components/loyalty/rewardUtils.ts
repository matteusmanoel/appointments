import { addDays, differenceInCalendarDays, format } from "date-fns";
import type {
  LoyaltyGrant,
  LoyaltyGrantStatus,
  LoyaltyReward,
  LoyaltyRewardType,
} from "@/lib/api";

export const REWARD_TYPE_LABELS: Record<LoyaltyRewardType, string> = {
  service_free: "Serviço grátis",
  discount_percent: "Desconto %",
  discount_fixed: "Desconto em R$",
  custom: "Personalizado",
};

export const GRANT_STATUS_LABELS: Record<LoyaltyGrantStatus, string> = {
  available: "Disponível",
  redeemed: "Resgatado",
  expired: "Expirado",
  canceled: "Cancelado",
};

export const EXPIRING_SOON_DAYS = 7;

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function formatBRL(value: number): string {
  return brl.format(value);
}

/** Remove acentos e caixa para buscas. */
export function normalizeText(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** Compara apenas dígitos para telefones. */
export function matchesSearch(query: string, ...fields: Array<string | null | undefined>): boolean {
  const q = normalizeText(query);
  if (!q) return true;
  const qDigits = q.replace(/\D/g, "");
  return fields.some((f) => {
    if (!f) return false;
    if (normalizeText(f).includes(q)) return true;
    return qDigits.length >= 3 && f.replace(/\D/g, "").includes(qDigits);
  });
}

type BenefitInput = {
  reward_type: LoyaltyRewardType;
  discount_value: number | null;
  service_name?: string | null;
};

/** Rótulo curto do benefício: "20% OFF", "R$ 15,00 OFF", "Serviço grátis", "Personalizado". */
export function benefitLabel(r: BenefitInput): string {
  switch (r.reward_type) {
    case "service_free":
      return "Serviço grátis";
    case "discount_percent":
      return r.discount_value != null ? `${Number(r.discount_value)}% OFF` : "Desconto %";
    case "discount_fixed":
      return r.discount_value != null ? `${formatBRL(Number(r.discount_value))} OFF` : "Desconto em R$";
    default:
      return "Personalizado";
  }
}

/** Benefício com o serviço vinculado, quando houver. */
export function benefitSummary(r: BenefitInput): string {
  const base = benefitLabel(r);
  return r.reward_type === "service_free" && r.service_name ? `${base} · ${r.service_name}` : base;
}

export type ExpiryTone = "none" | "ok" | "warning" | "expired";

export type ExpiryInfo = { label: string; tone: ExpiryTone; daysLeft: number | null };

export function getExpiryInfo(
  grant: Pick<LoyaltyGrant, "status" | "expires_at">,
  now: Date = new Date(),
): ExpiryInfo {
  if (!grant.expires_at) return { label: "Sem validade", tone: "none", daysLeft: null };
  const exp = new Date(grant.expires_at);
  if (Number.isNaN(exp.getTime())) return { label: "Sem validade", tone: "none", daysLeft: null };
  const days = differenceInCalendarDays(exp, now);
  if (grant.status !== "available") {
    return { label: `Validade: ${format(exp, "dd/MM/yyyy")}`, tone: "none", daysLeft: days };
  }
  if (days < 0) return { label: "Vencido", tone: "expired", daysLeft: days };
  if (days === 0) return { label: "Vence hoje", tone: "warning", daysLeft: 0 };
  const label = days === 1 ? "Vence amanhã" : `Vence em ${days} dias`;
  return { label, tone: days <= EXPIRING_SOON_DAYS ? "warning" : "ok", daysLeft: days };
}

export type GrantStatusFilter = "all" | LoyaltyGrantStatus;

export function countGrantsByStatus(grants: Array<Pick<LoyaltyGrant, "status">>): Record<GrantStatusFilter, number> {
  const counts: Record<GrantStatusFilter, number> = {
    all: grants.length,
    available: 0,
    redeemed: 0,
    expired: 0,
    canceled: 0,
  };
  for (const g of grants) counts[g.status] += 1;
  return counts;
}

export function filterGrants(grants: LoyaltyGrant[], status: GrantStatusFilter, query: string): LoyaltyGrant[] {
  return grants.filter(
    (g) =>
      (status === "all" || g.status === status) &&
      matchesSearch(query, g.client_name, g.client_phone, g.reward_name),
  );
}

/** Prêmios ativos do catálogo, com custo em pontos, que o saldo já cobre. */
export function affordableRewards(points: number, rewards: LoyaltyReward[]): LoyaltyReward[] {
  return rewards.filter((r) => r.active && r.points_required != null && r.points_required > 0 && r.points_required <= points);
}

/** Menor prêmio ativo (com custo em pontos) ainda fora do alcance. */
export function nextReward(points: number, rewards: LoyaltyReward[]): LoyaltyReward | null {
  const pricier = rewards
    .filter((r) => r.active && r.points_required != null && r.points_required > points)
    .sort((a, b) => (a.points_required ?? 0) - (b.points_required ?? 0));
  return pricier[0] ?? null;
}

export function pointsLabel(points: number | null): string {
  return points != null && points > 0 ? `${points} pts` : "Atribuição manual / Cortesia";
}

export type ValidityPreset = "none" | "15" | "30" | "60" | "custom";

/** Data local no formato YYYY-MM-DD. */
export function toDateInputValue(d: Date): string {
  return format(d, "yyyy-MM-dd");
}

export function computeExpiresAt(preset: ValidityPreset, customDate: string, now: Date = new Date()): string | null {
  if (preset === "none") return null;
  if (preset === "custom") return customDate || null;
  return toDateInputValue(addDays(now, Number(preset)));
}

export const REWARD_TEMPLATES: Array<{
  label: string;
  name: string;
  reward_type: LoyaltyRewardType;
  discount_value?: number;
}> = [
  { label: "Corte grátis", name: "Corte grátis", reward_type: "service_free" },
  { label: "20% OFF no próximo serviço", name: "20% OFF no próximo serviço", reward_type: "discount_percent", discount_value: 20 },
  { label: "Barba cortesia", name: "Barba cortesia", reward_type: "service_free" },
  { label: "R$ 15 OFF", name: "R$ 15 de desconto", reward_type: "discount_fixed", discount_value: 15 },
  { label: "Brinde / Pomada", name: "Brinde: pomada", reward_type: "custom" },
];

export const NOTE_CHIPS = ["Aniversário", "Cliente VIP", "Indicação", "Compensação"];

/**
 * Formatadores de exibição em pt-BR (somente leitura; para campos editáveis use input-masks).
 */
import { formatPhoneDisplay } from "@/lib/input-masks";

const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/**
 * Preço em reais no padrão brasileiro: 30 → "R$ 30,00", 1234.5 → "R$ 1.234,50".
 * Aceita número ou string numérica (a API devolve DECIMAL como string). Inválido → "R$ 0,00".
 * O espaço após "R$" é normal (não NBSP) para facilitar busca/cópia.
 */
export function formatBRL(value: number | string | null | undefined): string {
  const n = typeof value === "string" ? Number(value) : value;
  const safe = typeof n === "number" && Number.isFinite(n) ? n : 0;
  return BRL.format(safe).replace(/[\u00a0\u202f]/g, " ");
}

/** Telefone brasileiro para exibição: "5545999990002" → "(45) 99999-0002". */
export const formatPhone = formatPhoneDisplay;

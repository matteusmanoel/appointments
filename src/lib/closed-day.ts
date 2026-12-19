import { format } from "date-fns";
import type { BarbershopClosure, BusinessHours } from "@/lib/api";

const DAY_KEYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;

export type ClosedDayInfo = { closed: boolean; reason?: string };

/** Mensagem padrão exibida quando a barbearia não atende no dia. */
export function closedDayMessage(info: ClosedDayInfo): string {
  return info.reason
    ? `Barbearia fechada neste dia — Motivo: ${info.reason}`
    : "Barbearia fechada neste dia";
}

/**
 * Informa se a barbearia está fechada em `date`.
 * - Fechamento (`closed`) cadastrado para a data: fechado, com motivo se houver.
 * - Fechamento parcial com horário definido: aberto (a grade usa o horário do fechamento).
 * - Sem horário de funcionamento configurado (null/undefined): não dá para afirmar fechamento.
 * - Dia da semana sem expediente válido nos horários de funcionamento: fechado.
 */
export function getClosedDayInfo(
  date: Date,
  businessHours: BusinessHours | null | undefined,
  closures: Pick<BarbershopClosure, "closure_date" | "status" | "start_time" | "end_time" | "reason">[] | null | undefined,
): ClosedDayInfo {
  const str = format(date, "yyyy-MM-dd");
  const closure = (closures ?? []).find((c) => String(c.closure_date).slice(0, 10) === str);
  const reason = closure?.reason?.trim() || undefined;
  if (closure?.status === "closed") return { closed: true, reason };
  if (closure?.status === "open_partial" && closure.start_time != null && closure.end_time != null) {
    return { closed: false };
  }
  if (!businessHours || typeof businessHours !== "object") return { closed: false };
  const day = businessHours[DAY_KEYS[date.getDay()]];
  if (!day || typeof day !== "object" || !day.start || !day.end) return { closed: true };
  return { closed: false };
}

/** Valida e converte "YYYY-MM-DD" em Date (meio-dia local); null se inválido. */
export function parseDateParam(value: string | null | undefined): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(value + "T12:00:00");
  if (Number.isNaN(d.getTime())) return null;
  return format(d, "yyyy-MM-dd") === value ? d : null;
}

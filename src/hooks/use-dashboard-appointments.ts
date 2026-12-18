import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { appointmentsApi } from "@/lib/api";

export type DashboardRange = { from: Date | null; to: Date | null } | null | undefined;

/** Janela em que o resultado é considerado fresco: evita refetch ao montar widgets irmãos. */
export const DASHBOARD_APPOINTMENTS_STALE_MS = 30_000;

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

/** Parâmetros normalizados da listagem do Dashboard (período ou, sem período, o dia de hoje). */
export function dashboardAppointmentsParams(range: DashboardRange, today = todayISO()) {
  const fromStr = range?.from && range?.to ? format(range.from, "yyyy-MM-dd") : null;
  const toStr = range?.from && range?.to ? format(range.to, "yyyy-MM-dd") : null;
  return fromStr && toStr
    ? ({ kind: "range", from: fromStr, to: toStr } as const)
    : ({ kind: "day", date: today } as const);
}

/** queryKey única para Dashboard + widgets: mesma chave = 1 requisição compartilhada. */
export function dashboardAppointmentsKey(range: DashboardRange, today?: string) {
  const p = dashboardAppointmentsParams(range, today);
  return p.kind === "range"
    ? (["appointments", "dashboard", p.from, p.to] as const)
    : (["appointments", "dashboard", p.date, p.date] as const);
}

/**
 * Agendamentos do Dashboard compartilhados entre a página e seus widgets
 * (AppointmentsList, RankingCard). O React Query deduplica pela mesma queryKey.
 */
export function useDashboardAppointments(range: DashboardRange, options: { refetchInterval?: number } = {}) {
  const today = todayISO();
  const params = dashboardAppointmentsParams(range, today);
  return useQuery({
    queryKey: dashboardAppointmentsKey(range, today),
    queryFn: () =>
      params.kind === "range"
        ? appointmentsApi.list({ from: params.from, to: params.to })
        : appointmentsApi.list({ date: params.date }),
    staleTime: DASHBOARD_APPOINTMENTS_STALE_MS,
    refetchInterval: options.refetchInterval,
  });
}

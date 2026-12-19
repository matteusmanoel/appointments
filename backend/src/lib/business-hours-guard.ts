import { pool } from "../db.js";

/**
 * Trava determinística de funcionamento da barbearia para criação/remarcação de agendamentos.
 *
 * Usada pelo painel (POST/PATCH /api/appointments), pelas tools /api/tools e pelo agente de WhatsApp
 * (createAppointment / rescheduleAppointmentByAgent). O link público já valida via
 * validateSlotForPublicReschedule (mesma semântica de dia fechado).
 *
 * Regras:
 * - `scheduled_date` é uma data de calendário (YYYY-MM-DD) no fuso da barbearia; o dia da semana é
 *   calculado a partir dos componentes Y-M-D em UTC ao meio-dia, nunca a partir do relógio/UTC do servidor.
 * - Exceção por data em `barbershop_closures`: `closed` fecha o dia; `open_partial` com horários substitui o
 *   expediente do dia (inclusive abrindo um dia normalmente fechado), igual ao link público e ao agente.
 * - `business_hours` ausente/vazio/sem nenhum dia reconhecível => barbearia ainda não configurada: não bloqueia.
 * - Dia configurado como fechado (null, false, ausente, `closed: true`, `enabled/open: false`, sem
 *   início/fim válidos) => bloqueia.
 * - Início antes da abertura ou fim (início + duração) depois do fechamento => bloqueia.
 * - Intervalos de indisponibilidade do dia (ex.: almoço) => bloqueia.
 */

export type BusinessHoursBlockCode = "CLOSED_DAY" | "OUT_OF_HOURS" | "UNAVAILABLE_INTERVAL";

export type BusinessHoursCheck =
  | { ok: true }
  | { ok: false; code: BusinessHoursBlockCode; message: string };

type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: any[] }> };

const WEEKDAY_KEYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;
const WEEKDAY_ALIASES: Record<(typeof WEEKDAY_KEYS)[number], string[]> = {
  sunday: ["sunday", "sun", "domingo", "dom", "0", "7"],
  monday: ["monday", "mon", "segunda", "segunda-feira", "seg", "1"],
  tuesday: ["tuesday", "tue", "terca", "terça", "terça-feira", "ter", "2"],
  wednesday: ["wednesday", "wed", "quarta", "quarta-feira", "qua", "3"],
  thursday: ["thursday", "thu", "quinta", "quinta-feira", "qui", "4"],
  friday: ["friday", "fri", "sexta", "sexta-feira", "sex", "5"],
  saturday: ["saturday", "sat", "sabado", "sábado", "sab", "sáb", "6"],
};
const WEEKDAY_PT = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];

/** Índice do dia da semana (0 = domingo) de uma data YYYY-MM-DD, independente do fuso do processo. */
export function weekdayIndexOfIsoDate(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d, 12, 0, 0));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return dt.getUTCDay();
}

function parseTimeToMinutes(v: unknown): number | null {
  if (typeof v !== "string") return null;
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(v.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 24 || min > 59) return null;
  return h * 60 + min;
}

function minutesToHHmm(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

type Interval = { start: number; end: number };

function parseIntervals(raw: unknown): Interval[] {
  if (!Array.isArray(raw)) return [];
  const out: Interval[] = [];
  for (const x of raw) {
    if (x && typeof x === "object" && "start" in x && "end" in x) {
      const s = parseTimeToMinutes((x as { start: unknown }).start);
      const e = parseTimeToMinutes((x as { end: unknown }).end);
      if (s != null && e != null && e > s) out.push({ start: s, end: e });
    }
  }
  return out;
}

type DayWindow = { open: number; close: number; intervals: Interval[] };

/** Interpreta a configuração de um dia. null => fechado. */
function parseDayConfig(day: unknown): DayWindow | null {
  if (day == null || day === false) return null;
  if (typeof day !== "object") return null;
  const d = day as Record<string, unknown>;
  if (d.closed === true || d.enabled === false || d.is_open === false || d.open === false) return null;
  const startRaw = d.start ?? d.open ?? d.start_time ?? d.from;
  const endRaw = d.end ?? d.close ?? d.end_time ?? d.to;
  const open = parseTimeToMinutes(startRaw);
  const close = parseTimeToMinutes(endRaw);
  if (open == null || close == null || close <= open) return null;
  return { open, close, intervals: parseIntervals(d.unavailability_intervals) };
}

function normalizeBusinessHours(raw: unknown): Record<string, unknown> | null {
  let v = raw;
  if (typeof v === "string") {
    try {
      v = JSON.parse(v);
    } catch {
      return null;
    }
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  return v as Record<string, unknown>;
}

function findDayEntry(bh: Record<string, unknown>, idx: number): { present: boolean; value: unknown } {
  const keys = Object.keys(bh);
  for (const alias of WEEKDAY_ALIASES[WEEKDAY_KEYS[idx]]) {
    const hit = keys.find((k) => k.trim().toLowerCase() === alias);
    if (hit !== undefined) return { present: true, value: bh[hit] };
  }
  return { present: false, value: undefined };
}

function hasAnyWeekdayKey(bh: Record<string, unknown>): boolean {
  const all = new Set(Object.values(WEEKDAY_ALIASES).flat());
  return Object.keys(bh).some((k) => all.has(k.trim().toLowerCase()));
}

export type ClosureRow = {
  status: string;
  start_time: string | null;
  end_time: string | null;
  unavailability_intervals?: unknown;
} | null;

/**
 * Validação pura (sem banco) de um horário contra business_hours + exceção do dia.
 */
export function checkBusinessHoursForSlot(input: {
  businessHours: unknown;
  closure?: ClosureRow;
  date: string;
  time: string;
  durationMinutes: number;
}): BusinessHoursCheck {
  const idx = weekdayIndexOfIsoDate(input.date);
  if (idx == null) return { ok: true }; // data inválida é tratada pela validação de formato da rota
  const start = parseTimeToMinutes(input.time);
  if (start == null) return { ok: true };
  const duration = Number.isFinite(input.durationMinutes) && input.durationMinutes > 0 ? input.durationMinutes : 0;
  const end = start + duration;


  const closure = input.closure ?? null;
  if (closure?.status === "closed") {
    return {
      ok: false,
      code: "CLOSED_DAY",
      message: `A barbearia está fechada nesta data (${input.date.slice(8, 10)}/${input.date.slice(5, 7)}).`,
    };
  }

  let window: DayWindow | null = null;
  if (closure?.status === "open_partial" && closure.start_time && closure.end_time) {
    const open = parseTimeToMinutes(closure.start_time);
    const close = parseTimeToMinutes(closure.end_time);
    if (open != null && close != null && close > open) {
      window = { open, close, intervals: parseIntervals(closure.unavailability_intervals) };
    }
  }

  if (!window) {
    const bh = normalizeBusinessHours(input.businessHours);
    // Sem configuração de horários: não bloqueia (barbearia ainda não configurada / dados legados).
    if (!bh || !hasAnyWeekdayKey(bh)) return { ok: true };
    const entry = findDayEntry(bh, idx);
    window = entry.present ? parseDayConfig(entry.value) : null;
    if (!window) {
      return {
        ok: false,
        code: "CLOSED_DAY",
        message: `A barbearia está fechada neste dia (${WEEKDAY_PT[idx]}).`,
      };
    }
  }

  if (start < window.open || end > window.close) {
    return {
      ok: false,
      code: "OUT_OF_HOURS",
      message: `Horário fora do funcionamento da barbearia (${minutesToHHmm(window.open)} às ${minutesToHHmm(window.close)}).`,
    };
  }
  if (window.intervals.some((i) => start < i.end && i.start < end)) {
    return {
      ok: false,
      code: "UNAVAILABLE_INTERVAL",
      message: "Horário dentro de um intervalo de indisponibilidade da barbearia (ex.: almoço).",
    };
  }
  return { ok: true };
}

/** Lê business_hours e a exceção da data e valida o horário. `db` pode ser o pool ou uma conexão em transação. */
export async function assertBarbershopOpenForSlot(
  barbershopId: string,
  slot: { date: string; time: string; durationMinutes: number },
  db: Db = pool,
): Promise<BusinessHoursCheck> {
  const shop = await db.query("SELECT business_hours FROM public.barbershops WHERE id = $1", [barbershopId]);
  if (shop.rows.length === 0) return { ok: true };
  const closure = await db.query(
    "SELECT status, start_time::text AS start_time, end_time::text AS end_time, unavailability_intervals FROM public.barbershop_closures WHERE barbershop_id = $1 AND closure_date = $2::date",
    [barbershopId, slot.date],
  );
  return checkBusinessHoursForSlot({
    businessHours: shop.rows[0]?.business_hours,
    closure: (closure.rows[0] as ClosureRow) ?? null,
    date: slot.date,
    time: slot.time,
    durationMinutes: slot.durationMinutes,
  });
}

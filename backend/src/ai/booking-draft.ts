import { pool } from "../db.js";
import { isValidUuid } from "../lib/uuid.js";
import { addDaysIso, formatDateBr, formatTimePt, weekdayShortPtFromIso } from "./date-calendar.js";
import { parseConfirmCard, type ConfirmCard } from "./agent/confirmation-card.js";
import type { UnavailableReason } from "./slot-fit.js";

export type BookingDraftStatus = "collecting" | "offered" | "awaiting_name" | "closed";

export type BookingDraftPhase = "idle" | "collecting" | "rebook_eligible" | "confirming";

export type PendingProposal = {
  service_ids: string[];
  service_name: string;
};

export type BookingDraft = {
  service_ids?: string[];
  service_name?: string;
  barber_id?: string;
  barber_name?: string;
  date?: string;
  time?: string;
  /** Floor ("após as 18"), not an exact clock. */
  after_time?: string;
  total_price?: number;
  status: BookingDraftStatus;
  appointment_id?: string;
  /** Conversation phase — drives rebook and affirmation resolution without keyword guards. */
  phase?: BookingDraftPhase;
  /** Last service/barber the agent suggested to the client. Resolved when client affirms. */
  pendingProposal?: PendingProposal | null;
  /** What the agent asked in its last turn. Used to resolve bare affirmations. */
  lastAgentQuestion?: "service" | "usual_service" | "datetime" | "confirm" | "barber" | null;
  /** Previous turn offered the waitlist for the clock already on this draft. */
  waitlistOffer?: boolean;
  /** "Vai ser o de sempre, X?" já foi dito neste agendamento: não sugerir de novo (aceito, recusado ou ignorado). */
  usualSuggested?: boolean;
  /** 2–3 horários concretos oferecidos neste pedido; «o mais cedo» escolhe o primeiro, não refaz a busca. */
  offeredTimes?: string[];
  /** Card de confirmação/cancelamento/lembrete ainda no ar, com TTL. */
  confirmCard?: ConfirmCard | null;
  /**
   * Card copiado de outra conversa. O «sim» não executa: o agente reapresenta
   * o card se o horário ainda for futuro e estiver livre.
   */
  confirmCardReplay?: boolean;
};

/** Falha da tool de horários: fala segura, sem expor automação nem se passar por humano. */
export const NEXT_SLOTS_UNAVAILABLE_SAFE =
  "Não consegui ver os horários agora. Me diz um horário que te atenda, ou a gente tenta de novo.";

export type CatalogService = {
  id: string;
  name: string;
  category?: string;
  price?: number;
};

export type CatalogBarber = {
  id: string;
  name: string;
};

const STATUSES = new Set<BookingDraftStatus>(["collecting", "offered", "awaiting_name", "closed"]);

export function emptyBookingDraft(): BookingDraft {
  return { status: "collecting" };
}

export function parseBookingDraft(raw: unknown): BookingDraft {
  if (!raw || typeof raw !== "object") return emptyBookingDraft();
  const r = raw as Record<string, unknown>;
  const status = STATUSES.has(r.status as BookingDraftStatus) ? (r.status as BookingDraftStatus) : "collecting";
  const serviceIds = Array.isArray(r.service_ids)
    ? r.service_ids.map((id) => String(id)).filter((id) => isValidUuid(id))
    : undefined;
  const barberId = typeof r.barber_id === "string" && isValidUuid(r.barber_id) ? r.barber_id : undefined;
  const date = typeof r.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : undefined;
  const timeRaw = typeof r.time === "string" ? r.time.replace(/^(\d{2}):(\d{2})(?::\d{2})?$/, "$1:$2") : "";
  const time = /^\d{2}:\d{2}$/.test(timeRaw) ? timeRaw : undefined;
  const afterRaw = typeof r.after_time === "string" ? r.after_time.replace(/^(\d{2}):(\d{2})(?::\d{2})?$/, "$1:$2") : "";
  const afterTime = /^\d{2}:\d{2}$/.test(afterRaw) ? afterRaw : undefined;
  const appointmentId =
    typeof r.appointment_id === "string" && isValidUuid(r.appointment_id) ? r.appointment_id : undefined;
  const total = Number(r.total_price);
  const PHASES = new Set<BookingDraftPhase>(["idle", "collecting", "rebook_eligible", "confirming"]);
  const phase = PHASES.has(r.phase as BookingDraftPhase) ? (r.phase as BookingDraftPhase) : undefined;
  const QUESTIONS = new Set(["service", "usual_service", "datetime", "confirm", "barber"]);
  const lastAgentQuestion = QUESTIONS.has(r.lastAgentQuestion as string)
    ? (r.lastAgentQuestion as BookingDraft["lastAgentQuestion"])
    : undefined;
  const pendingProposalRaw = r.pendingProposal;
  const pendingProposal: PendingProposal | null | undefined =
    pendingProposalRaw === null
      ? null
      : pendingProposalRaw &&
        typeof pendingProposalRaw === "object" &&
        Array.isArray((pendingProposalRaw as Record<string, unknown>).service_ids)
        ? {
            service_ids: ((pendingProposalRaw as Record<string, unknown>).service_ids as unknown[])
              .map(String)
              .filter(isValidUuid),
            service_name:
              typeof (pendingProposalRaw as Record<string, unknown>).service_name === "string"
                ? ((pendingProposalRaw as Record<string, unknown>).service_name as string).trim()
                : "",
          }
        : undefined;
  return {
    status,
    ...(serviceIds?.length ? { service_ids: serviceIds } : {}),
    ...(typeof r.service_name === "string" && r.service_name.trim()
      ? { service_name: r.service_name.trim() }
      : {}),
    ...(barberId ? { barber_id: barberId } : {}),
    ...(typeof r.barber_name === "string" && r.barber_name.trim() ? { barber_name: r.barber_name.trim() } : {}),
    ...(date ? { date } : {}),
    ...(time ? { time } : {}),
    ...(afterTime ? { after_time: afterTime } : {}),
    ...(Number.isFinite(total) ? { total_price: total } : {}),
    ...(appointmentId ? { appointment_id: appointmentId } : {}),
    ...(phase ? { phase } : {}),
    ...(lastAgentQuestion ? { lastAgentQuestion } : {}),
    ...(pendingProposal !== undefined ? { pendingProposal } : {}),
    ...(r.waitlistOffer === true ? { waitlistOffer: true } : {}),
    ...(r.usualSuggested === true ? { usualSuggested: true } : {}),
    ...(Array.isArray(r.offeredTimes)
      ? {
          offeredTimes: (r.offeredTimes as unknown[])
            .map((t) => String(t).slice(0, 5))
            .filter((t) => /^\d{2}:\d{2}$/.test(t)),
        }
      : {}),
    ...(r.confirmCard === null
      ? {}
      : (() => {
          const card = parseConfirmCard(r.confirmCard);
          return card ? { confirmCard: card } : {};
        })()),
    ...(r.confirmCardReplay === true ? { confirmCardReplay: true } : {}),
  };
}

function sameIds(a?: string[], b?: string[]): boolean {
  const left = [...(a ?? [])].sort().join(",");
  const right = [...(b ?? [])].sort().join(",");
  return left === right;
}

/** Merge patch onto previous draft. Omission does not clear. Material change resets offered → collecting. */
export type BookingDraftPatch = Omit<Partial<BookingDraft>, "time" | "offeredTimes"> & {
  time?: string | null;
  offeredTimes?: string[] | null;
};

export function mergeBookingDraft(
  prev: BookingDraft,
  patch: BookingDraftPatch,
): BookingDraft {
  const next: BookingDraft = { ...prev, status: prev.status ?? "collecting" };
  const keys: Array<keyof BookingDraft> = [
    "service_ids",
    "service_name",
    "barber_id",
    "barber_name",
    "date",
    "time",
    "after_time",
    "total_price",
    "appointment_id",
    "phase",
    "pendingProposal",
    "lastAgentQuestion",
    "waitlistOffer",
    "usualSuggested",
    "offeredTimes",
    "confirmCard",
    "confirmCardReplay",
  ];
  let materialChanged = false;
  for (const key of keys) {
    const value = patch[key];
    // time: undefined/null no patch (chave presente) limpa a hora velha, para um «sim» não fechar com ela.
    // after_time não é apagado aqui — o piso do rascunho segue valendo na próxima busca.
    if (key === "time" && "time" in patch && (value === undefined || value === null || value === "")) {
      if (next.time) materialChanged = true;
      delete next.time;
      continue;
    }
    if (key === "offeredTimes") {
      if (value === null) {
        delete next.offeredTimes;
      } else if (Array.isArray(value)) {
        const times = (value as unknown[])
          .map((t) => String(t).slice(0, 5))
          .filter((t) => /^\d{2}:\d{2}$/.test(t));
        next.offeredTimes = times;
      }
      continue;
    }
    // Estes dois campos têm "null" explícito = limpar (a proposta já foi aceita, recusada ou trocada).
    if (key === "pendingProposal") {
      if (value === null) delete next.pendingProposal;
      else if (value && typeof value === "object" && (value as PendingProposal).service_ids?.length) {
        next.pendingProposal = value as PendingProposal;
      }
      continue;
    }
    if (key === "lastAgentQuestion" && value === null) {
      delete next.lastAgentQuestion;
      continue;
    }
    if (key === "confirmCard") {
      if (value === null) delete next.confirmCard;
      else {
        const card = parseConfirmCard(value);
        if (card) next.confirmCard = card;
      }
      continue;
    }
    if (key === "confirmCardReplay") {
      if (value === true) next.confirmCardReplay = true;
      else if (value === false) delete next.confirmCardReplay;
      continue;
    }
    if (value === undefined || value === null || value === "") continue;
    if (key === "service_ids") {
      const ids = (value as string[]).filter((id) => isValidUuid(id));
      if (!ids.length) continue;
      if (!sameIds(next.service_ids, ids)) materialChanged = true;
      next.service_ids = ids;
      continue;
    }
    if (key === "total_price") {
      const n = Number(value);
      if (!Number.isFinite(n)) continue;
      next.total_price = n;
      continue;
    }
    if (key === "waitlistOffer") {
      next.waitlistOffer = value === true;
      continue;
    }
    if (key === "usualSuggested") {
      if (value === true) next.usualSuggested = true;
      continue;
    }
    const asText = String(value).trim();
    if (!asText) continue;
    if (key === "barber_id" || key === "appointment_id") {
      if (!isValidUuid(asText)) continue;
    }
    if (
      (key === "date" || key === "time" || key === "after_time" || key === "barber_id" || key === "appointment_id") &&
      next[key] !== asText
    ) {
      materialChanged = true;
    }
    (next as Record<string, unknown>)[key] = asText;
  }
  if (patch.status && STATUSES.has(patch.status)) {
    next.status = patch.status;
  } else if (materialChanged) {
    next.status = "collecting";
  }
  if (next.status === "closed") {
    delete next.confirmCard;
  } else if (materialChanged && !("confirmCard" in patch)) {
    delete next.confirmCard;
  }
  return next;
}

/**
 * Apply a turn patch. A floor replaces an exact clock; an exact clock clears the floor.
 * "Ou após" without its own clock promotes the previous exact time into the floor.
 */
export function applyTurnToDraft(
  prev: BookingDraft,
  patch: Partial<BookingDraft>,
  opts?: { floorWithoutClock?: boolean },
): BookingDraft {
  const withFloor =
    opts?.floorWithoutClock && !patch.after_time && prev.time
      ? { ...patch, after_time: prev.time }
      : patch;
  const next = mergeBookingDraft(prev, withFloor);
  if (withFloor.after_time && /^\d{2}:\d{2}$/.test(withFloor.after_time)) {
    delete next.time;
    if (next.status === "offered" || next.status === "awaiting_name") next.status = "collecting";
  } else if (withFloor.time && /^\d{2}:\d{2}$/.test(String(withFloor.time))) {
    delete next.after_time;
  }
  return next;
}

/** Concrete offer the client can accept. The floor is no longer the search key. */
export function lockOfferedSlot(
  prev: BookingDraft,
  slot: {
    date: string;
    time: string;
    barber_id?: string;
    barber_name?: string;
    appointment_id?: string;
    status?: BookingDraftStatus;
  },
): BookingDraft {
  const next = mergeBookingDraft(prev, {
    date: slot.date,
    time: slot.time,
    ...(slot.barber_id ? { barber_id: slot.barber_id } : {}),
    ...(slot.barber_name ? { barber_name: slot.barber_name } : {}),
    ...(slot.appointment_id ? { appointment_id: slot.appointment_id } : {}),
    status: slot.status ?? "offered",
    offeredTimes: null,
  });
  delete next.after_time;
  delete next.offeredTimes;
  return next;
}

export function draftIsCloseable(draft: BookingDraft): boolean {
  return (
    (draft.status === "offered" || draft.status === "awaiting_name") &&
    Boolean(draft.date) &&
    Boolean(draft.time) &&
    Boolean(draft.barber_id) &&
    (draft.service_ids?.length ?? 0) > 0
  );
}

function fold(text: string): string {
  return (text ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Keyword-based service inference — for contexts where full resolveServiceFromText
 * is not needed (e.g. historical-text fallback, inline catalog selection).
 * Exported so agent.ts can reuse instead of duplicating.
 */
export function inferServiceKeyword(
  text: string,
): "corte" | "barba" | "sobrancelha" | "combo" | null {
  const t = fold(text);
  if (/\bcorte\s*\+\s*barba\b|\bcorte\s+e\s+barba\b|\bcombo\b/.test(t)) return "combo";
  if (/\bcorte\b/.test(t) && /\bbarba\b/.test(t) && !/\bcorte\b.{0,16}\bou\b.{0,16}\bbarba\b/.test(t)) return "combo";
  if (/\bbarba\b/.test(t)) return "barba";
  if (/\bsobrancelha\b/.test(t)) return "sobrancelha";
  if (/\bcabelo|cortar|corte\b/.test(t)) return "corte";
  return null;
}

/**
 * Select one service from the catalog given raw user text.
 * Replaces the repeated `inferServiceKeyword + findBy` inline pattern in agent.ts.
 */
export function pickServiceFromCatalog(
  text: string,
  services: CatalogService[],
): CatalogService | undefined {
  if (!services.length) return undefined;
  const keyword = inferServiceKeyword(text);
  const findBy = (n: string) => services.find((s) => fold(s.name).includes(fold(n)));
  if (keyword === "combo") {
    return findBy("corte e barba") ?? findBy("corte + barba") ?? findBy("corte") ?? services[0];
  }
  if (keyword === "barba") return findBy("barba") ?? services[0];
  if (keyword === "sobrancelha") return findBy("sobrancelha") ?? services[0];
  if (keyword === "corte") return findBy("corte") ?? services[0];
  return services[0];
}

export type ServiceResolution = {
  /** Exactly one catalog service (the combo counts as one). */
  match?: CatalogService;
  /**
   * Two or more distinct catalog services named in the same turn ("corte e sobrancelha",
   * "corte, barba e sobrancelha", "corte e barba" without a combo). Never collapsed to one.
   */
  matches?: CatalogService[];
  ambiguous?: { simple: CatalogService; combo: CatalogService };
};

const SERVICE_STOPWORDS = new Set(["com", "sem", "para", "pra", "mais", "completo", "completa", "masculino", "feminino", "simples", "tradicional"]);

/** Search tokens for a catalog name: "Pezinho/Acabamento" → ["pezinho", "acabamento"]. */
function serviceTokens(name: string): string[] {
  return fold(name)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !SERVICE_STOPWORDS.has(w));
}

function wordIn(t: string, word: string): boolean {
  return new RegExp(`(^|[^a-z0-9])${escapeRe(word)}([^a-z0-9]|$)`).test(t);
}

function isComboService(s: CatalogService): boolean {
  const n = fold(s.name);
  return fold(s.category ?? "") === "combo" || (/\bcorte\b/.test(n) && /\bbarba\b/.test(n));
}

function dedupeServices(list: CatalogService[]): CatalogService[] {
  const seen = new Set<string>();
  return list.filter((s) => {
    if (seen.has(s.id)) return false;
    seen.add(s.id);
    return true;
  });
}

function toResolution(list: CatalogService[]): ServiceResolution {
  const unique = dedupeServices(list);
  if (unique.length >= 2) return { matches: unique };
  if (unique.length === 1) return { match: unique[0] };
  return {};
}

/** Corte and barba both asked for in the same turn ("corte e barba", "corte + barba", "cabelo e barba", "barba e corte"). */
const BOTH_CORTE_BARBA_RE =
  /\b(corte|cabelo)\s*(?:e|\+|&|com|de|mais)\s*(?:a\s+|o\s+)?barba\b|\bbarba\s*(?:e|\+|&|com|mais)\s*(?:o\s+)?(corte|cabelo)\b/;

/**
 * Resolve the catalog service(s) the client named in free text.
 *
 * Precedence (each step only runs when the previous did not decide):
 *  1. Explicit exclusion of corte ("não o corte", "sem corte", "só a barba") → barba (+ other named extras).
 *  2. Corte and barba together ("corte e barba", "corte + barba", "corte com barba", "combo")
 *     → the combo when the catalog has one, otherwise corte AND barba (never only one of them).
 *  3. Every other catalog service named in the turn (full name or a distinctive word) is kept:
 *     two or more distinct services come back in `matches`, nothing is dropped.
 *  4. A single "corte" when the catalog has simple and combo → ambiguous (asks), unless the
 *     client said "só o corte"/"corte masculino" or wrote the exact catalog name.
 *
 * A short catalog name contained in the text (e.g. "Barba") never beats a combo or a list.
 */
export function resolveServiceFromText(
  text: string,
  services: CatalogService[],
): ServiceResolution {
  const t0 = fold(text);
  if (!t0 || !services.length) return {};
  const combos = services.filter(isComboService);
  const combo = services.find((s) => fold(s.category ?? "") === "combo") ?? combos[0];
  const simple = services.find((s) => /\bcorte\b/.test(fold(s.name)) && !/\bbarba\b/.test(fold(s.name)));
  const barbaOnly = services.find((s) => /\bbarba\b/.test(fold(s.name)) && !/\bcorte\b/.test(fold(s.name)));

  // Full catalog names written verbatim ("Barba completa", "Corte + Barba"). Longest first; each
  // matched span is blanked so "Barba completa" does not also count as a bare "barba".
  let t = ` ${t0} `;
  const fullNamed: CatalogService[] = [];
  for (const s of [...services].sort((a, b) => fold(b.name).length - fold(a.name).length)) {
    const n = fold(s.name);
    if (n.length < 4) continue;
    const re = new RegExp(`(^|[^a-z0-9])${escapeRe(n)}(?=[^a-z0-9]|$)`);
    if (re.test(t)) {
      fullNamed.push(s);
      t = t.replace(re, "$1 ");
    }
  }

  const negatesCorte =
    /\bnao\b[^.!?]{0,24}\bcorte\b/.test(t0) ||
    /\bsem\s+(o\s+)?corte\b/.test(t0) ||
    /\b(so|apenas|somente)\s+(a\s+)?barba\b/.test(t0);
  const corteOrBarba = /\bcorte\b.{0,16}\bou\b.{0,16}\bbarba\b|\bbarba\b.{0,16}\bou\b.{0,16}\bcorte\b/.test(t0);
  const saysCorte = /\bcorte\b/.test(t0) || (/\b(cortar?|aparar|cabelo)\b/.test(t0) && !/\bbarba\b/.test(t0));
  const saysBarba = /\bbarba\b/.test(t0);
  const wantsBoth =
    !negatesCorte &&
    !corteOrBarba &&
    (BOTH_CORTE_BARBA_RE.test(t0) || /\bcombo\b/.test(t0) || (/\bcorte\b/.test(t0) && saysBarba));

  // Other catalog services named by a distinctive word ("sobrancelha", "pezinho", "hidratação").
  const coreIds = new Set([simple?.id, barbaOnly?.id, ...combos.map((c) => c.id)].filter(Boolean) as string[]);
  const extras: CatalogService[] = [];
  for (const s of services) {
    if (coreIds.has(s.id)) continue;
    if (fullNamed.some((f) => f.id === s.id)) {
      extras.push(s);
      continue;
    }
    if (serviceTokens(s.name).some((w) => wordIn(t, w))) extras.push(s);
  }
  const fullNamedCombo = fullNamed.find((s) => combos.some((c) => c.id === s.id));

  // 1. Explicit exclusion of corte.
  if (negatesCorte && saysBarba && barbaOnly) {
    return toResolution([barbaOnly, ...extras]);
  }

  // 2. Corte + barba together.
  if (wantsBoth) {
    const chosenCombo = fullNamedCombo ?? combo;
    if (chosenCombo) return toResolution([chosenCombo, ...extras]);
    if (/\bcombo\b/.test(t0) && !simple && !barbaOnly) return toResolution(extras);
    return toResolution([simple, barbaOnly, ...extras].filter(Boolean) as CatalogService[]);
  }
  if (fullNamedCombo) return toResolution([fullNamedCombo, ...extras]);

  // 3./4. Corte and barba individually, plus extras.
  const picked: CatalogService[] = [];
  let corteAmbiguous = false;
  if (saysCorte && simple && !negatesCorte) {
    const explicitSimple =
      fullNamed.some((s) => s.id === simple.id) ||
      /\b(so|apenas|somente)\s+(o\s+)?corte\b|\bcorte\s+masculino\b/.test(t0);
    if (combo && !explicitSimple && !corteOrBarba) corteAmbiguous = true;
    else picked.push(simple);
  }
  if (saysBarba && barbaOnly && !corteOrBarba) picked.push(barbaOnly);
  picked.push(...extras);

  if (corteAmbiguous && simple && combo) {
    // Corte alone is ambiguous; with other services named, keep the list and let the corte stay simple
    // only when the client listed several things ("corte e sobrancelha").
    if (picked.length === 0) return { ambiguous: { simple, combo } };
    return toResolution([simple, ...picked]);
  }
  return toResolution(picked);
}

/** Ids and display name for the draft from a resolution (single, combo or several). */
export function servicePatchFromResolution(
  resolved: ServiceResolution,
): Pick<BookingDraft, "service_ids" | "service_name" | "total_price"> | null {
  const list = resolved.matches?.length ? resolved.matches : resolved.match ? [resolved.match] : [];
  if (!list.length) return null;
  const prices = list.map((s) => s.price);
  const total = prices.every((p) => typeof p === "number" && Number.isFinite(p))
    ? (prices as number[]).reduce((a, b) => a + b, 0)
    : undefined;
  return {
    service_ids: list.map((s) => s.id),
    service_name: list.map((s) => s.name).join(" + "),
    ...(total !== undefined ? { total_price: total } : {}),
  };
}

/** All service ids a resolution names (empty when none or ambiguous). */
export function resolvedServiceIds(resolved: ServiceResolution): string[] {
  if (resolved.matches?.length) return resolved.matches.map((s) => s.id);
  return resolved.match ? [resolved.match.id] : [];
}

/**
 * Service ids for a availability check.
 * A service named in this turn wins. Otherwise the appointment already on file wins.
 * "Corte" against a booked combo is not a new choice.
 */
export function resolveCheckServiceIds(params: {
  namedMatchId?: string;
  /** Several services named this turn ("corte e sobrancelha"). All of them win together. */
  namedMatchIds?: string[];
  namedAmbiguous: boolean;
  draftServiceIds?: string[];
  upcomingServiceIds?: string[];
  argServiceIds?: string[];
}): { serviceIds: string[] } | { ask: "ambiguous" | "missing" } {
  if (params.namedMatchIds?.length) return { serviceIds: [...new Set(params.namedMatchIds)] };
  if (params.namedMatchId) return { serviceIds: [params.namedMatchId] };
  const carried = params.draftServiceIds?.length
    ? params.draftServiceIds
    : params.upcomingServiceIds?.length
      ? params.upcomingServiceIds
      : [];
  if (carried.length) return { serviceIds: carried };
  if (params.namedAmbiguous) return { ask: "ambiguous" };
  if (params.argServiceIds?.length) return { serviceIds: params.argServiceIds };
  return { ask: "missing" };
}

/**
 * Detects multiple distinct services explicitly named in the same message
 * (e.g. "corte, barba e sobrancelha") and returns all matching catalog items.
 * The `service_ids` array (and create_appointment) already support N services
 * on the same appointment — this only fills the extraction gap so a message
 * naming 3 services doesn't collapse into a single (or zero) service.
 *
 * Returns an empty array when fewer than 2 distinct services are detected —
 * callers should fall back to `resolveServiceFromText` for the single/ambiguous
 * case (this function does not replicate that ambiguity handling).
 */
export function resolveMultipleServicesFromText(
  text: string,
  services: CatalogService[],
): CatalogService[] {
  return resolveServiceFromText(text, services).matches ?? [];
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Match a catalog barber mentioned in the turn ("o Lucas" → Lucas Lima). No hardcoded names. */
export function resolveBarberFromText(text: string, barbers: CatalogBarber[]): CatalogBarber | undefined {
  const t = fold(text);
  if (!t || !barbers.length) return undefined;
  let best: { barber: CatalogBarber; score: number } | undefined;
  for (const barber of barbers) {
    const folded = fold(barber.name);
    if (!folded) continue;
    const first = folded.split(/\s+/)[0] ?? "";
    if (folded.length >= 4 && t.includes(folded)) {
      const score = folded.length + 20;
      if (!best || score > best.score) best = { barber, score };
      continue;
    }
    if (first.length >= 3 && new RegExp(`\\b${escapeRe(first)}\\b`).test(t)) {
      const score = first.length;
      if (!best || score > best.score) best = { barber, score };
    }
  }
  return best?.barber;
}

/**
 * When the client names a specific barber ("com o João") who does not resolve to
 * anyone in the roster (resolveBarberFromText returns nothing), returns that raw
 * name so callers can disclose the substitution ("Não temos o João, mas...")
 * instead of silently offering a different barber. Returns null when no name was
 * mentioned or when it resolved to a real barber.
 */
export function unknownNamedBarberFromText(text: string, barbers: CatalogBarber[]): string | null {
  const mentioned = text.match(/\bcom\s+o\s+([A-Za-zÀ-ÖØ-öø-ÿ']{3,})/i)?.[1];
  if (!mentioned) return null;
  return resolveBarberFromText(text, barbers) ? null : mentioned;
}

export function pickRequestedBarber(
  barbers: Array<{ barber_id?: string; barber_name?: string }>,
  preferredId?: string,
): { barber_id: string; barber_name: string } | undefined {
  const valid = barbers.filter((b) => typeof b.barber_id === "string" && isValidUuid(b.barber_id));
  if (preferredId && isValidUuid(preferredId)) {
    const hit = valid.find((b) => b.barber_id === preferredId);
    if (hit) return { barber_id: hit.barber_id!, barber_name: String(hit.barber_name ?? "").trim() };
  }
  const first = valid[0];
  if (!first?.barber_id) return undefined;
  return { barber_id: first.barber_id, barber_name: String(first.barber_name ?? "").trim() };
}

function firstNameOf(full: string): string {
  const t = full.trim().replace(/^o\s+/i, "");
  return t.split(/\s+/)[0] ?? t;
}

function sameBarberName(a?: string, b?: string): boolean {
  const left = fold(a ?? "");
  const right = fold(b ?? "");
  if (!left || !right) return !left && !right;
  return left === right || left.startsWith(right) || right.startsWith(left);
}

function formatAltPhrase(
  alts: Array<{ time: string; barber_name?: string }>,
  requestedBarberName: string,
): string {
  const items = alts.slice(0, 2);
  if (!items.length) return "";
  const names = items.map((a) => (a.barber_name ?? "").trim()).filter(Boolean);
  const allSame = names.length === items.length && names.every((n) => sameBarberName(n, names[0]));
  const allRequested = !names.length || names.every((n) => sameBarberName(n, requestedBarberName));

  const timeBit = (time: string) => `*${formatTimePt(time)}*`;
  if (items.length === 1) {
    const a = items[0]!;
    const name = !allRequested && a.barber_name ? ` com o ${firstNameOf(a.barber_name)}` : "";
    return `Tenho às ${timeBit(a.time)}${name}`;
  }
  const [a, b] = items;
  if (allRequested) {
    return `Tenho às ${timeBit(a.time)} ou às ${timeBit(b.time)}`;
  }
  if (allSame) {
    return `Tenho às ${timeBit(a.time)} ou às ${timeBit(b.time)} com o ${firstNameOf(names[0]!)}`;
  }
  const nameA = a.barber_name && !sameBarberName(a.barber_name, requestedBarberName) ? ` com o ${firstNameOf(a.barber_name)}` : "";
  const nameB = b.barber_name && !sameBarberName(b.barber_name, requestedBarberName) ? ` com o ${firstNameOf(b.barber_name)}` : "";
  return `Tenho às ${timeBit(a.time)}${nameA} ou às ${timeBit(b.time)}${nameB}`;
}

export function composeAskService(params?: { usualName?: string | null; formal?: boolean }): string {
  const usual = (params?.usualName ?? "").trim();
  if (params?.formal) {
    if (usual) return `Qual serviço gostaria de agendar? O de sempre, *${usual}*, se possível?`;
    return "Qual serviço você gostaria de agendar?";
  }
  if (usual) return `Qual serviço deseja? O de sempre, *${usual}*?`;
  return "Qual serviço deseja?";
}

/** O serviço de sempre do cliente que volta, ou null quando não há histórico confiável. */
export type UsualService = { service_ids: string[]; service_name: string };

/**
 * "O de sempre": combo mais frequente (2+ vezes) → último agendamento → memória (confiança >= 0.5).
 * Só vale se todos os serviços ainda existem no catálogo; o nome vem do catálogo, nunca do texto do histórico.
 */
export function resolveUsualService(params: {
  favorites: {
    last: { service_ids: string[] } | null;
    frequent: Array<{ service_ids: string[]; count: number }>;
  } | null;
  memory: { preferred_services?: string[]; preferred_services_conf?: number } | null;
  catalog: CatalogService[];
}): UsualService | null {
  const byId = new Map(params.catalog.map((s) => [s.id, s]));
  const fromIds = (ids: string[] | undefined): UsualService | null => {
    const list = (ids ?? []).map((id) => byId.get(id));
    if (!list.length || list.some((s) => !s)) return null;
    const services = list as CatalogService[];
    return { service_ids: services.map((s) => s.id), service_name: services.map((s) => s.name).join(" + ") };
  };
  const top = params.favorites?.frequent?.find((f) => f.count >= 2);
  const fromHistory = fromIds(top?.service_ids) ?? fromIds(params.favorites?.last?.service_ids);
  if (fromHistory) return fromHistory;
  const mem = params.memory;
  if (mem?.preferred_services?.length && (mem.preferred_services_conf ?? 0) >= 0.5) {
    const byName = new Map(params.catalog.map((s) => [s.name.trim().toLowerCase(), s]));
    const hit = mem.preferred_services.map((n) => byName.get(String(n).trim().toLowerCase()));
    if (hit.every(Boolean)) return fromIds((hit as CatalogService[]).map((s) => s.id));
  }
  return null;
}

/** Sugere o serviço de sempre e espera o aceite. Sem a palavra "confirma", para não virar fechamento de agendamento. */
export function composeSuggestUsualService(params: { usualName: string; barberName?: string | null }): string {
  const barber = (params.barberName ?? "").trim().split(/\s+/)[0];
  const withBarber = barber ? `, com o ${barber}` : "";
  return `Vai ser o de sempre, *${params.usualName.trim()}*${withBarber}?`;
}

/** A última fala do agente foi a sugestão do de sempre? O "sim" só vale para ela, nunca para outra pergunta. */
export function assistantSuggestedUsualService(text: string): boolean {
  return /\bvai ser o de sempre,/i.test(text ?? "");
}

export function composeAmbiguousCorte(params: { simpleName: string; comboName: string }): string {
  return `Seria só o *${params.simpleName}* ou o combo *${params.comboName}*?`;
}

export function composeClosedDay(params: {
  weekdayPt: string;
  dateBr?: string;
  nextOpenWeekdayPt?: string | null;
}): string {
  const day = params.weekdayPt.trim() || "nesse dia";
  if (params.nextOpenWeekdayPt) {
    return `Nesse ${day} a barbearia não abre[[MSG]]Posso te encaixar ${params.nextOpenWeekdayPt.replace(/-feira$/, "")}. Fica bom pra você?`;
  }
  return `Nesse ${day} a barbearia não abre. Qual outro dia te atende?`;
}

/** Once we invite last_fit, that clock is the draft candidate — not the refused request. */
export function offeredClockFromUnavailable(params: {
  requestedTime: string;
  reason: UnavailableReason | null;
  lastFitTime?: string | null;
}): string {
  const requested = params.requestedTime.slice(0, 5);
  const lastFit = (params.lastFitTime ?? "").slice(0, 5);
  if (
    (params.reason === "hours_overflow" || params.reason === "past") &&
    /^\d{2}:\d{2}$/.test(lastFit)
  ) {
    return lastFit;
  }
  return /^\d{2}:\d{2}$/.test(requested) ? requested : lastFit;
}

export function composeHoursOverflow(params: {
  lastFitTime?: string | null;
  lastFitBarberName?: string | null;
  isToday: boolean;
  nextOpenWeekdayPt?: string | null;
  /** The time the client actually asked for — lets us explain *why* it doesn't fit. */
  requestedTime?: string | null;
  /** Opening time of the window, so "before opening" can be named explicitly. */
  opensAt?: string | null;
}): string {
  const who = params.lastFitBarberName ? ` com o ${firstNameOf(params.lastFitBarberName)}` : "";
  if (params.lastFitTime) {
    const when = formatTimePt(params.lastFitTime);
    const day = params.isToday ? "hoje" : "nesse dia";
    const requested = (params.requestedTime ?? "").slice(0, 5);
    const offered = params.lastFitTime.slice(0, 5);
    const opens = (params.opensAt ?? "").slice(0, 5);
    const beforeOpening = Boolean(requested && opens && requested < opens);
    if (beforeOpening) {
      return `Abrimos às ${formatTimePt(opens)}, então o primeiro horário ${day} é às ${when}${who}[[MSG]]Fica bom pra você?`;
    }
    if (requested && requested !== offered) {
      return `Às ${formatTimePt(requested)} não cabe ${day}. Posso te encaixar às ${when}${who}[[MSG]]Fica bom pra você?`;
    }
    return `Posso te encaixar ${day} às ${when}${who}[[MSG]]Fica bom pra você?`;
  }
  if (params.nextOpenWeekdayPt) {
    return `Posso te encaixar ${params.nextOpenWeekdayPt.replace(/-feira$/, "")}${who}[[MSG]]Fica bom pra você?`;
  }
  return "Qual outro horário te atende?";
}

export function composeOccupiedSlot(params: {
  barberName: string;
  timeHHmm: string;
  alternatives: Array<{ time: string; barber_name?: string }>;
  sameTimeOthers?: Array<{ barber_name?: string }>;
  /** Barbeiro + hora + dia já pinados: não troca de profissional. */
  holdRequestedBarber?: boolean;
}): string {
  const timePt = formatTimePt(params.timeHHmm);
  const rawName = params.barberName.trim().replace(/^o\s+/i, "");
  const who = rawName ? `o ${firstNameOf(rawName)}` : "o barbeiro";
  if (params.holdRequestedBarber) {
    const alt = (params.alternatives ?? []).find((slot) => slot.time && slot.time !== params.timeHHmm);
    if (alt?.time) {
      return (
        `Nesse horário ${who} está atendendo[[MSG]]` +
        `${formatTimePt(alt.time)} com ele está livre. Quer esse?`
      );
    }
    return (
      `Nesse horário ${who} está atendendo[[MSG]]` +
      `Se quiser, te aviso se esse horário das ${timePt} com ele abrir.`
    );
  }
  const other = (params.sameTimeOthers ?? []).find((b) => b.barber_name && !sameBarberName(b.barber_name, rawName));
  if (other?.barber_name) {
    const otherFirst = firstNameOf(other.barber_name);
    return (
      `Neste horário ${who} estará atendendo[[MSG]]` +
      `Posso te encaixar com o ${otherFirst} às ${timePt}. Fica bom? Ou seria só com o ${firstNameOf(rawName || "barbeiro")} mesmo`
    );
  }
  const alts = params.alternatives.slice(0, 2);
  if (alts.length === 0) {
    return `Esse horário das ${timePt} com ${who} já está preenchido[[MSG]]Posso ver outro dia ou horário?`;
  }
  const phrase = formatAltPhrase(alts, rawName);
  return `Esse horário das ${timePt} com ${who} já está preenchido[[MSG]]${phrase}. Qual prefere?`;
}

export function composeUnavailableReply(params: {
  reason: UnavailableReason | null;
  barberName: string;
  timeHHmm: string;
  alternatives: Array<{ time: string; barber_name?: string }>;
  sameTimeOthers?: Array<{ barber_name?: string }>;
  holdRequestedBarber?: boolean;
  weekdayPt?: string;
  nextOpenWeekdayPt?: string | null;
  lastFitTime?: string | null;
  lastFitBarberName?: string | null;
  isToday?: boolean;
  opensAt?: string | null;
}): string {
  if (params.reason === "closed") {
    return composeClosedDay({
      weekdayPt: params.weekdayPt ?? "",
      nextOpenWeekdayPt: params.nextOpenWeekdayPt,
    });
  }
  if (params.reason === "hours_overflow" || params.reason === "past") {
    return composeHoursOverflow({
      lastFitTime: params.lastFitTime,
      lastFitBarberName: params.lastFitBarberName,
      isToday: Boolean(params.isToday),
      nextOpenWeekdayPt: params.nextOpenWeekdayPt,
      requestedTime: params.timeHHmm,
      opensAt: params.opensAt,
    });
  }
  return composeOccupiedSlot({
    barberName: params.barberName,
    timeHHmm: params.timeHHmm,
    alternatives: params.alternatives,
    sameTimeOthers: params.holdRequestedBarber ? [] : params.sameTimeOthers,
    holdRequestedBarber: params.holdRequestedBarber,
  });
}

/**
 * One concrete slot the client can accept with a short yes.
 * Two options, or a day with no clock, stay unlocked.
 */
export function concreteAlternativeToLock(params: {
  date: string;
  reason: UnavailableReason | null;
  requestedTime: string;
  requestedBarberId?: string;
  requestedBarberName?: string;
  holdRequestedBarber?: boolean;
  /** This message named another catalog barber. Otherwise the current barber stays. */
  allowOtherBarber?: boolean;
  lastFit?: { time: string; barber_id?: string; barber_name?: string } | null;
  alternatives: Array<{ time: string; barber_id?: string; barber_name?: string }>;
  sameTimeOthers?: Array<{ barber_id?: string; barber_name?: string }>;
}): { date: string; time: string; barber_id?: string; barber_name?: string } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.date)) return null;
  const clock = (value?: string) => {
    const time = (value ?? "").slice(0, 5);
    return /^\d{2}:\d{2}$/.test(time) ? time : "";
  };
  if (params.reason === "hours_overflow" || params.reason === "past") {
    const time = clock(params.lastFit?.time);
    if (!time) return null;
    return {
      date: params.date,
      time,
      barber_id: params.lastFit?.barber_id || params.requestedBarberId,
      barber_name: params.lastFit?.barber_name || params.requestedBarberName,
    };
  }
  if (params.reason !== "occupied") return null;
  const requested = clock(params.requestedTime);
  if (params.holdRequestedBarber) {
    const alts = params.alternatives.filter((slot) => {
      const time = clock(slot.time);
      if (!time || time === requested) return false;
      if (params.requestedBarberId && slot.barber_id && slot.barber_id !== params.requestedBarberId) return false;
      return true;
    });
    // Com o barbeiro fixo, composeOccupiedSlot oferece UMA hora ("16h com ele está livre. Quer esse?"):
    // a primeira alternativa. O rascunho tem de guardar essa mesma hora, senão o "sim" repete a hora ocupada.
    const alt = alts[0];
    if (!alt) return null;
    return {
      date: params.date,
      time: clock(alt.time),
      barber_id: params.requestedBarberId || alt.barber_id,
      barber_name: params.requestedBarberName || alt.barber_name,
    };
  }
  const others = params.allowOtherBarber
    ? (params.sameTimeOthers ?? []).filter((barber) => barber.barber_id || barber.barber_name)
    : [];
  if (others.length === 1 && requested) {
    const other = others[0]!;
    return {
      date: params.date,
      time: requested,
      barber_id: other.barber_id,
      barber_name: other.barber_name,
    };
  }
  if (params.alternatives.length === 1 && clock(params.alternatives[0]?.time)) {
    const alt = params.alternatives[0]!;
    return {
      date: params.date,
      time: clock(alt.time),
      barber_id: alt.barber_id || params.requestedBarberId,
      barber_name: alt.barber_name || params.requestedBarberName,
    };
  }
  return null;
}

/** Service and clock are already on the draft, and this message names a barber without a new hour. */
export function shouldComposeNamedBarberCard(params: {
  messageNamesCatalogBarber: boolean;
  draftHasService: boolean;
  draftHasClock: boolean;
  messageHasClock: boolean;
}): boolean {
  return (
    params.messageNamesCatalogBarber &&
    params.draftHasService &&
    params.draftHasClock &&
    !params.messageHasClock
  );
}

/** The first concrete hour that can be locked. A day with no clock stays unlocked. */
export function firstLockableSlot(
  slots: Array<{ time?: string; barber_id?: string; barber_name?: string }>,
): { time: string; barber_id: string; barber_name?: string } | null {
  for (const slot of slots) {
    const time = String(slot.time ?? "").slice(0, 5);
    if (!/^\d{2}:\d{2}$/.test(time) || !slot.barber_id) continue;
    return {
      time,
      barber_id: slot.barber_id,
      ...(slot.barber_name ? { barber_name: slot.barber_name } : {}),
    };
  }
  return null;
}

export async function loadBookingDraft(conversationId: string): Promise<BookingDraft> {
  try {
    const r = await pool.query<{ booking_draft: unknown }>(
      `SELECT booking_draft FROM public.ai_conversation_runtime WHERE conversation_id = $1`,
      [conversationId],
    );
    return parseBookingDraft(r.rows[0]?.booking_draft);
  } catch {
    return emptyBookingDraft();
  }
}

export async function saveBookingDraft(conversationId: string, draft: BookingDraft): Promise<void> {
  try {
    await pool.query(
      `INSERT INTO public.ai_conversation_runtime (conversation_id, booking_draft, updated_at)
       VALUES ($1, $2::jsonb, now())
       ON CONFLICT (conversation_id) DO UPDATE SET booking_draft = $2::jsonb, updated_at = now()`,
      [conversationId, JSON.stringify(draft)],
    );
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "42P01" || code === "42703") return;
    console.warn("[booking-draft] save failed:", e instanceof Error ? e.message : e);
  }
}

/** Texto combinado com o Mateus para o fim do expediente sem vaga hoje. */
export const CLOSING_TODAY_THEN_TOMORROW =
  "Já estamos encerrando por hoje, mas podemos encontrar um horário pra você amanhã";

function formatHourListPt(timesHHmm: string[]): string {
  const parts = timesHHmm.map((t) => `às ${formatTimePt(t)}`);
  if (parts.length <= 1) return parts[0] ?? "";
  if (parts.length === 2) return `${parts[0]} ou ${parts[1]}`;
  return `${parts.slice(0, -1).join(", ")} ou ${parts[parts.length - 1]}`;
}

export function dayWordForOffer(dateIso: string, todayIso: string): string {
  if (dateIso === todayIso) return "hoje";
  if (dateIso === addDaysIso(todayIso, 1)) return "amanhã";
  const short = weekdayShortPtFromIso(dateIso);
  const br = formatDateBr(dateIso);
  const ddmm = br.length >= 5 ? br.slice(0, 5) : br;
  const prep = /s[aá]bado|domingo/i.test(short) ? "no" : "na";
  return `${prep} ${short} ${ddmm}`;
}

/**
 * 2–3 horários concretos. Quando hoje já encerrou, usa a fala combinada e oferece o próximo dia com vaga.
 */
export function composeNextAvailableOffer(params: {
  timesHHmm: string[];
  dateIso: string;
  todayIso: string;
  rolledFromToday?: boolean;
}): string {
  const hours = formatHourListPt(params.timesHHmm.slice(0, 3));
  if (!hours) return "";
  if (params.rolledFromToday) {
    // Sempre a fala combinada, sem nomear o dia (nem «segunda», nem o calendário).
    return `${CLOSING_TODAY_THEN_TOMORROW}[[MSG]]Tenho ${hours}. Qual fica melhor?`;
  }
  return `Consigo te atender ${dayWordForOffer(params.dateIso, params.todayIso)} ${hours}. Qual prefere?`;
}


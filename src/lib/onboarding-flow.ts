/**
 * Regras puras do onboarding (Typeform). Estado de conclusão por barbearia (localStorage)
 * e gatilho da sessão (sessionStorage), mais utilitários do pareamento do WhatsApp.
 */
import { toBrazilInternationalDigits } from "@/lib/input-masks";

export const ONBOARDING_DONE_KEY_PREFIX = "navalhia_onboarding_done:";
export const ONBOARDING_TRIGGER_KEY = "navalhia_show_onboarding";
/** "Agora não"/"Conectar depois": o overlay não reabre sozinho (retomada pelo checklist do Dashboard). */
export const ONBOARDING_DISMISSED_KEY_PREFIX = "navalhia_onboarding_dismissed:";

export type OnboardingStepId = "whatsapp" | "barbers" | "services" | "hours" | "connect";

/** DDI 55 + 10/11 dígitos. Retorna null se inválido. */
export function normalizeBrazilWhatsApp(raw: string): string | null {
  const digits = toBrazilInternationalDigits(raw);
  if (!digits.startsWith("55")) return null;
  if (digits.length !== 12 && digits.length !== 13) return null;
  return digits;
}

export function onboardingSteps(plan: { pro: boolean }): OnboardingStepId[] {
  const base: OnboardingStepId[] = ["whatsapp", "barbers", "services", "hours"];
  return plan.pro ? [...base, "connect"] : base;
}

export function isOnboardingDone(barbershopId: string | undefined | null): boolean {
  if (!barbershopId) return false;
  try {
    return localStorage.getItem(ONBOARDING_DONE_KEY_PREFIX + barbershopId) === "1";
  } catch {
    return false;
  }
}

export function markOnboardingDone(barbershopId: string | undefined | null): void {
  if (!barbershopId) return;
  try {
    localStorage.setItem(ONBOARDING_DONE_KEY_PREFIX + barbershopId, "1");
    sessionStorage.removeItem(ONBOARDING_TRIGGER_KEY);
  } catch {
    /* storage indisponível */
  }
}

export function isOnboardingDismissed(barbershopId: string | undefined | null): boolean {
  if (!barbershopId) return false;
  try {
    return localStorage.getItem(ONBOARDING_DISMISSED_KEY_PREFIX + barbershopId) === "1";
  } catch {
    return false;
  }
}

/**
 * Persiste o descarte do overlay automático. A retomada continua disponível pelo checklist
 * do Dashboard (rota /app/onboarding-inicial, que não depende deste estado).
 */
export function dismissOnboarding(barbershopId: string | undefined | null): void {
  if (!barbershopId) return;
  try {
    localStorage.setItem(ONBOARDING_DISMISSED_KEY_PREFIX + barbershopId, "1");
  } catch {
    /* storage indisponível */
  }
}

/** Chamado após a primeira troca de senha. */
export function markOnboardingTrigger(): void {
  try {
    sessionStorage.setItem(ONBOARDING_TRIGGER_KEY, "1");
  } catch {
    /* ignore */
  }
}

export function shouldShowOnboarding(barbershopId: string | undefined | null): boolean {
  if (!barbershopId) return false;
  try {
    if (isOnboardingDone(barbershopId)) return false;
    if (isOnboardingDismissed(barbershopId)) return false;
    return sessionStorage.getItem(ONBOARDING_TRIGGER_KEY) === "1";
  } catch {
    return false;
  }
}

/** Sem número no link: só abre o app. */
export function buildWhatsAppOpenUrl(): { primary: string; fallback: string } {
  return { primary: "whatsapp://", fallback: "https://wa.me/" };
}

export type CopyOpenDeps = {
  writeClipboard?: (text: string) => Promise<void>;
  /** Fallback legado (textarea + execCommand). Retorna true se copiou. */
  legacyCopy?: (text: string) => boolean;
  open?: (url: string, target?: string, features?: string) => unknown;
  /** Navegação para o deep link (não usa window.open, que bloqueia esquemas custom). */
  navigate?: (url: string) => void;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  isVisible?: () => boolean;
  fallbackDelayMs?: number;
};

function legacyCopyDefault(text: string): boolean {
  if (typeof document === "undefined") return false;
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  ta.style.pointerEvents = "none";
  document.body.appendChild(ta);
  try {
    ta.select();
    return typeof document.execCommand === "function" && document.execCommand("copy");
  } catch {
    return false;
  } finally {
    document.body.removeChild(ta);
  }
}

/** Copia o código e abre o WhatsApp (deep link; se a página continuar visível, abre o fallback web). */
export async function copyAndOpenWhatsApp(
  code: string,
  deps: CopyOpenDeps = {},
): Promise<{ copied: boolean }> {
  const writeClipboard =
    deps.writeClipboard ??
    (typeof navigator !== "undefined" && navigator.clipboard?.writeText
      ? (t: string) => navigator.clipboard.writeText(t)
      : undefined);
  const legacy = deps.legacyCopy ?? legacyCopyDefault;
  const open = deps.open ?? ((u: string, t?: string, f?: string) => window.open(u, t, f));
  const navigate = deps.navigate ?? ((u: string) => { window.location.href = u; });
  const schedule = deps.setTimeout ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const isVisible = deps.isVisible ?? (() => typeof document === "undefined" || document.visibilityState === "visible");
  const delay = deps.fallbackDelayMs ?? 1200;

  let copied = false;
  try {
    if (writeClipboard) {
      await writeClipboard(code);
      copied = true;
    }
  } catch {
    copied = false;
  }
  if (!copied) {
    try {
      copied = legacy(code);
    } catch {
      copied = false;
    }
  }

  const { primary, fallback } = buildWhatsAppOpenUrl();
  navigate(primary);
  schedule(() => {
    if (isVisible()) open(fallback, "_blank", "noopener");
  }, delay);
  return { copied };
}

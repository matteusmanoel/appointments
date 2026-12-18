/**
 * Controle do vídeo de splash exibido no primeiro acesso.
 * Mostra uma única vez por navegador (localStorage) e nunca em prefers-reduced-motion.
 */
export const INTRO_SEEN_KEY = "navalhia_intro_seen";

/** Marca o splash como já exibido (não volta a aparecer nos próximos acessos). */
export function markIntroSeen(): void {
  try {
    localStorage.setItem(INTRO_SEEN_KEY, "1");
  } catch {
    /* localStorage indisponível (modo privado): apenas não persiste */
  }
}

/** True quando o usuário pediu menos movimento no sistema. */
export function prefersReducedMotion(): boolean {
  try {
    return (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  } catch {
    return false;
  }
}

/**
 * Decide se o vídeo de splash deve rodar neste acesso.
 * Não roda se: já foi visto, prefers-reduced-motion ativo, ou storage inacessível.
 */
export function shouldShowIntro(): boolean {
  if (prefersReducedMotion()) return false;
  try {
    return localStorage.getItem(INTRO_SEEN_KEY) !== "1";
  } catch {
    return false;
  }
}

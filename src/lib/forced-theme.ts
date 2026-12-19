/**
 * Rotas públicas com visual dark de marca (LP, login e páginas legais linkadas no rodapé da LP).
 * Nelas o tema é forçado para "dark" via `forcedTheme` do next-themes: a classe do <html>
 * vira "dark" (e color-scheme: dark), mas a preferência salva em localStorage
 * ("navalhia-theme") NÃO é alterada. No painel (/app/*) o tema segue livre (light/dark/sistema).
 */
export const FORCED_DARK_PATHS = ["/", "/login", "/privacidade", "/termos", "/cancelamento"] as const;

function normalizePath(pathname: string): string {
  if (!pathname) return "/";
  const trimmed = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return trimmed || "/";
}

export function getForcedThemeForPath(pathname: string): "dark" | undefined {
  const path = normalizePath(pathname);
  return (FORCED_DARK_PATHS as readonly string[]).includes(path) ? "dark" : undefined;
}

import type { ReactNode } from "react";
import { ThemeProvider } from "next-themes";
import { getForcedThemeForPath } from "@/lib/forced-theme";

export const THEME_STORAGE_KEY = "navalhia-theme";

type AppThemeProviderProps = {
  /** Rota atual; define se o tema dark é forçado (LP e páginas públicas de marca). */
  pathname: string;
  children: ReactNode;
};

/**
 * Provider de tema único da aplicação.
 * - Painel: padrão do sistema, com toggle light/dark salvo em localStorage.
 * - LP e públicas de marca: dark fixo (forcedTheme), sem sobrescrever a preferência salva.
 */
export function AppThemeProvider({ pathname, children }: AppThemeProviderProps) {
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      storageKey={THEME_STORAGE_KEY}
      enableSystem
      disableTransitionOnChange
      forcedTheme={getForcedThemeForPath(pathname)}
    >
      {children}
    </ThemeProvider>
  );
}

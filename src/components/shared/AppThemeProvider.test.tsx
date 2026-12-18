import { beforeEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { useTheme } from "next-themes";
import { AppThemeProvider, THEME_STORAGE_KEY } from "./AppThemeProvider";
import { getForcedThemeForPath } from "@/lib/forced-theme";

function ThemeProbe() {
  const { theme, forcedTheme } = useTheme();
  return (
    <span data-testid="probe">
      {theme ?? ""}|{forcedTheme ?? ""}
    </span>
  );
}

describe("getForcedThemeForPath", () => {
  it("força dark na LP e nas páginas públicas de marca", () => {
    for (const p of ["/", "/login", "/privacidade", "/termos", "/cancelamento", "/login/"]) {
      expect(getForcedThemeForPath(p)).toBe("dark");
    }
  });

  it("não força tema no painel nem em outras rotas", () => {
    for (const p of ["/app", "/app/dashboard", "/app/configuracoes", "/b/barbearia", "/onboarding"]) {
      expect(getForcedThemeForPath(p)).toBeUndefined();
    }
  });
});

describe("AppThemeProvider", () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.className = "";
    document.documentElement.style.colorScheme = "";
  });

  it("LP abre em dark mesmo com preferência/sistema em light, sem sobrescrever localStorage", () => {
    localStorage.setItem(THEME_STORAGE_KEY, "light");
    render(
      <AppThemeProvider pathname="/">
        <ThemeProbe />
      </AppThemeProvider>,
    );
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.classList.contains("light")).toBe(false);
    expect(document.documentElement.style.colorScheme).toBe("dark");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
    expect(screen.getByTestId("probe").textContent).toBe("light|dark");
  });

  it("LP em dark também sem preferência salva (padrão do sistema light no jsdom)", () => {
    render(
      <AppThemeProvider pathname="/">
        <ThemeProbe />
      </AppThemeProvider>,
    );
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });

  it("painel volta a respeitar a preferência salva ao sair da LP", () => {
    localStorage.setItem(THEME_STORAGE_KEY, "light");
    const { rerender } = render(
      <AppThemeProvider pathname="/">
        <ThemeProbe />
      </AppThemeProvider>,
    );
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    rerender(
      <AppThemeProvider pathname="/app/dashboard">
        <ThemeProbe />
      </AppThemeProvider>,
    );
    expect(document.documentElement.classList.contains("light")).toBe(true);
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(screen.getByTestId("probe").textContent).toBe("light|");
  });

  it("painel segue o padrão do sistema quando não há preferência", () => {
    render(
      <AppThemeProvider pathname="/app/dashboard">
        <ThemeProbe />
      </AppThemeProvider>,
    );
    // matchMedia do jsdom (setup) responde light
    expect(document.documentElement.classList.contains("light")).toBe(true);
  });
});

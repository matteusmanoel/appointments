import { describe, expect, it, beforeEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { ThemeProvider } from "next-themes";
import { ThemeToggle } from "./ThemeToggle";

function renderToggle(defaultTheme = "system") {
  return render(
    <ThemeProvider attribute="class" defaultTheme={defaultTheme} storageKey="navalhia-theme" enableSystem>
      <ThemeToggle />
    </ThemeProvider>,
  );
}

describe("ThemeToggle", () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.className = "";
  });

  it("é um botão de 1 clique (sem menu de 3 opções)", () => {
    renderToggle();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.queryByText("Sistema")).not.toBeInTheDocument();
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("system → claro (prefers-color-scheme light no jsdom): um clique vai para escuro e salva", async () => {
    renderToggle();
    const btn = await screen.findByRole("button", { name: "Mudar para tema escuro" });
    act(() => {
      fireEvent.click(btn);
    });
    expect(localStorage.getItem("navalhia-theme")).toBe("dark");
    expect(await screen.findByRole("button", { name: "Mudar para tema claro" })).toBeInTheDocument();
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Mudar para tema claro" }));
    });
    expect(localStorage.getItem("navalhia-theme")).toBe("light");
  });
});

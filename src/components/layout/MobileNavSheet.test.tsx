import { describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Link, MemoryRouter, useLocation, useNavigate, type NavigateFunction } from "react-router-dom";
import { MobileNavSheet } from "./MobileNavSheet";

vi.mock("./SidebarContent", () => ({
  SidebarContent: ({ onNavigate }: { onNavigate?: () => void }) => (
    <nav>
      <Link to="/app/integracoes" onClick={onNavigate}>
        Integrações
      </Link>
      {/* Link sem onNavigate: simula navegação que não passa pelo clique do item */}
      <Link to="/app/configuracoes">Configurações</Link>
    </nav>
  ),
}));

const nav: { navigate: NavigateFunction | null; pathname: string } = { navigate: null, pathname: "" };

function Harness() {
  const [open, setOpen] = useState(false);
  nav.navigate = useNavigate();
  nav.pathname = useLocation().pathname;
  return <MobileNavSheet open={open} onOpenChange={setOpen} onRequestLogout={() => {}} onRequestUpgrade={() => {}} />;
}

function renderSheet() {
  render(
    <MemoryRouter initialEntries={["/app/dashboard"]}>
      <Harness />
    </MemoryRouter>,
  );
  return nav;
}

describe("MobileNavSheet", () => {
  it("abre com botão X visível (aria-label Fechar menu) e fecha por ele", () => {
    renderSheet();
    fireEvent.click(screen.getByRole("button", { name: "Abrir menu" }));
    const close = screen.getByRole("button", { name: "Fechar menu" });
    expect(close).toBeInTheDocument();
    expect(close.className).toContain("opacity-100");
    fireEvent.click(close);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("usa largura confortável e deixa backdrop à direita", () => {
    renderSheet();
    fireEvent.click(screen.getByRole("button", { name: "Abrir menu" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog.className).toContain("w-[85vw]");
    expect(dialog.className).toContain("max-w-[320px]");
    expect(dialog.className).not.toMatch(/(^|\s)w-full(\s|$)/);
  });

  it("fecha ao clicar em um item de navegação", () => {
    const router = renderSheet();
    fireEvent.click(screen.getByRole("button", { name: "Abrir menu" }));
    fireEvent.click(screen.getByRole("link", { name: "Integrações" }));
    expect(router.pathname).toBe("/app/integracoes");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("fecha quando a rota muda mesmo sem clique no item", () => {
    const router = renderSheet();
    fireEvent.click(screen.getByRole("button", { name: "Abrir menu" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    act(() => {
      router.navigate?.("/app/configuracoes");
    });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import Integracoes, { buildIntegrationsRedirect } from "./Integracoes";

function Where() {
  const l = useLocation();
  return <div data-testid="loc">{l.pathname + l.search}</div>;
}

describe("Integracoes (redirect legado)", () => {
  it("mapeia step e openDiagnostic para Configurações", () => {
    expect(buildIntegrationsRedirect("?step=preview&openDiagnostic=1")).toBe(
      "/app/configuracoes?secao=whatsapp&step=preview&openDiagnostic=1",
    );
    expect(buildIntegrationsRedirect("")).toBe("/app/configuracoes?secao=whatsapp");
  });

  it("redireciona a rota", () => {
    render(
      <MemoryRouter initialEntries={["/app/integracoes?step=hours"]}>
        <Routes>
          <Route path="/app/integracoes" element={<Integracoes />} />
          <Route path="/app/configuracoes" element={<Where />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByTestId("loc").textContent).toBe("/app/configuracoes?secao=whatsapp&step=hours");
  });
});

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const loginWithToken = vi.hoisted(() => vi.fn(async () => undefined));
const getSession = vi.hoisted(() =>
  vi.fn(async () => ({ email: "mateus@example.com", token: "jwt-1", barbershop_name: "NavalhIA do Mateus" })),
);

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ loginWithToken }),
}));

vi.mock("@/lib/api", () => ({
  billingApi: { getSession: () => getSession() },
  authApi: { forgotPassword: vi.fn() },
}));

import Onboarding from "./Onboarding";

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/onboarding?session_id=cs_test"]}>
      <Routes>
        <Route path="/onboarding" element={<Onboarding />} />
        <Route path="/app" element={<div>painel</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("Pagamento confirmado", () => {
  beforeEach(() => {
    loginWithToken.mockReset();
    loginWithToken.mockResolvedValue(undefined);
    getSession.mockClear();
  });

  it("mostra só o próximo passo e entra no painel ao clicar", async () => {
    renderPage();
    const button = await screen.findByRole("button", { name: "Entrar no painel" });
    expect(screen.getByRole("heading", { name: "Pagamento confirmado" })).toBeInTheDocument();
    expect(screen.getByText("Na próxima tela você define sua senha.")).toBeInTheDocument();
    expect(screen.getByText("mateus@example.com")).toBeInTheDocument();
    expect(screen.getByText(/Suporte:/)).toBeInTheDocument();
    expect(screen.queryByText(/Próximos passos/)).toBeNull();
    expect(screen.queryByText("Entrando...")).toBeNull();

    fireEvent.click(button);

    await waitFor(() => expect(screen.getByText("painel")).toBeInTheDocument());
    expect(loginWithToken).toHaveBeenCalledWith("jwt-1", { skipRefetch: true });
  });

  it("se o login falha, o botão volta a poder ser clicado", async () => {
    loginWithToken.mockRejectedValueOnce(new Error("falhou"));
    renderPage();
    const button = await screen.findByRole("button", { name: "Entrar no painel" });
    fireEvent.click(button);
    await waitFor(() => expect(screen.getByRole("button", { name: "Entrar no painel" })).toBeEnabled());
    expect(screen.queryByText("painel")).toBeNull();
  });
});

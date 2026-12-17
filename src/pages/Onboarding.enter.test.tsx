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
    getSession.mockReset();
    getSession.mockResolvedValue({ email: "mateus@example.com", token: "jwt-1", barbershop_name: "NavalhIA do Mateus" });
  });

  it("entra no painel assim que o token chega, sem tela intermediária", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText("painel")).toBeInTheDocument());
    expect(loginWithToken).toHaveBeenCalledWith("jwt-1", { skipRefetch: true });
    expect(screen.queryByRole("button", { name: "Entrar no painel" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Atualizar" })).toBeNull();
  });

  it("se o login falha, o botão volta a poder ser clicado", async () => {
    loginWithToken.mockRejectedValueOnce(new Error("falhou"));
    renderPage();
    const button = await screen.findByRole("button", { name: "Entrar no painel" });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    await waitFor(() => expect(screen.getByText("painel")).toBeInTheDocument());
    expect(loginWithToken).toHaveBeenCalledTimes(2);
  });

  it("enquanto o acesso não fica pronto, mostra preparando e não oferece Atualizar", async () => {
    getSession.mockResolvedValue({ email: "mateus@example.com", message: "aguarde" });
    renderPage();
    expect(await screen.findByText("Preparando seu painel...")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Atualizar" })).toBeNull();
  });
});

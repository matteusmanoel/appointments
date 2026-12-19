import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MainLayout } from "./MainLayout";

const logout = vi.fn();

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    profile: {
      id: "u1",
      email: "dono@barbearia.test",
      full_name: "Dono",
      barbershop_id: "b1",
      role: "admin",
      billing_plan: "pro",
      barbershops: [{ id: "b1", name: "Centro" }],
    },
    logout,
    switchBarbershop: vi.fn(),
    setSelectedScope: vi.fn(),
    switchingBarbershop: false,
    switchError: null,
    clearSwitchError: vi.fn(),
    selectedScope: null,
  }),
}));

// Componentes pesados e irrelevantes para o fluxo de logout.
vi.mock("@/components/CheckoutModal", () => ({
  AccountCheckoutModal: ({ open }: { open: boolean }) => (open ? <div role="dialog">Checkout</div> : null),
}));
vi.mock("@/components/onboarding/OnboardingGate", () => ({ OnboardingGate: () => null }));
vi.mock("@/components/layout/AiUsageAlertBadge", () => ({ AiUsageAlertBadge: () => null }));
vi.mock("@/components/shared/ChangePasswordModal", () => ({ ChangePasswordModal: () => null }));

function renderLayout() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/app/dashboard"]}>
        <MainLayout>
          <p>Conteúdo</p>
        </MainLayout>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("MainLayout — logout no menu mobile", () => {
  it("fecha o menu lateral sem desmontar a confirmação de logout", async () => {
    renderLayout();
    fireEvent.click(screen.getByRole("button", { name: "Abrir menu" }));
    const menu = screen.getByRole("dialog", { name: "Menu de navegação" });
    const sairButtons = Array.from(menu.querySelectorAll("button")).filter((b) => b.textContent?.trim() === "Sair");
    expect(sairButtons).toHaveLength(1);
    fireEvent.click(sairButtons[0]);

    // O menu fecha...
    expect(screen.queryByRole("dialog", { name: "Menu de navegação" })).toBeNull();
    // ...e a confirmação continua aberta e funcional.
    const confirm = screen.getByRole("alertdialog", { name: "Sair da conta" });
    expect(confirm).toBeInTheDocument();
    const confirmButton = Array.from(confirm.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Sair");
    await act(async () => {
      fireEvent.click(confirmButton!);
    });
    expect(logout).toHaveBeenCalledTimes(1);
  });
});

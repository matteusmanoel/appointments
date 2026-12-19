import { describe, it, expect, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { vi } from "vitest";
import { SetupChecklist } from "./SetupChecklist";

vi.mock("@/components/CheckoutModal", () => ({ AccountCheckoutModal: () => null }));

function renderIt(props: Partial<React.ComponentProps<typeof SetupChecklist>>) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <SetupChecklist
          profile={{ barbershop_id: "b1", billing_plan: "pro" } as never}
          barbershop={{ id: "b1" }}
          servicesCount={0}
          barbersCount={0}
          whatsappConnected={false}
          {...props}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("SetupChecklist", () => {
  beforeEach(() => localStorage.clear());

  it("nao renderiza skeleton nem container enquanto carrega", () => {
    const { container } = renderIt({ loading: true });
    expect(container.firstChild).toBeNull();
  });

  it("mostra pendencias quando os dados confirmam e limpa o flag de completo", () => {
    localStorage.setItem("navalhia_setup_complete_b1", "1");
    renderIt({ loading: false });
    expect(screen.getByText(/Complete seu setup/)).toBeInTheDocument();
    expect(localStorage.getItem("navalhia_setup_complete_b1")).toBeNull();
  });
});

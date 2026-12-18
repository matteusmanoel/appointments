import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const m = vi.hoisted(() => ({
  profile: { id: "p", email: "a@b.c", barbershop_id: "b1", role: "admin", billing_plan: "essential" } as Record<string, unknown>,
  shopGet: vi.fn(),
  barbersList: vi.fn(),
  servicesList: vi.fn(),
  patch: vi.fn(),
  start: vi.fn(),
  status: vi.fn(),
  copyAndOpen: vi.fn(),
}));

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ profile: m.profile }) }));
vi.mock("@/lib/toast-helpers", () => ({ toastSuccess: vi.fn(), toastError: vi.fn() }));
vi.mock("./AiSetupChat", () => ({ AiSetupChat: () => <div>ai-chat</div> }));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    barbershopsApi: { get: m.shopGet, patch: m.patch },
    barbersApi: { list: m.barbersList, create: vi.fn() },
    servicesApi: { list: m.servicesList, create: vi.fn() },
    whatsappApi: { start: m.start, status: m.status },
  };
});
vi.mock("@/lib/onboarding-flow", async () => {
  const actual = await vi.importActual<typeof import("@/lib/onboarding-flow")>("@/lib/onboarding-flow");
  return { ...actual, copyAndOpenWhatsApp: m.copyAndOpen };
});

import { OnboardingFlow } from "./OnboardingFlow";

function renderFlow() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <OnboardingFlow onFinish={vi.fn()} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const next = async () => fireEvent.click(await screen.findByRole("button", { name: /Continuar|Concluir$/ }));

async function goThroughToHoursEnd() {
  fireEvent.click(screen.getByText("Configurar passo a passo"));
  await waitFor(() => expect(screen.getByLabelText("WhatsApp da barbearia")).toHaveValue("(45) 99999-9999"));
  await next();
  await screen.findByText("Quem atende na barbearia?");
  await next();
  await screen.findByText("Quais serviços você oferece?");
  await next();
  await screen.findByText("Quando você abre?");
}

describe("OnboardingFlow", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    m.shopGet.mockReset().mockResolvedValue({ id: "b1", name: "X", phone: "5545999999999" });
    m.barbersList.mockReset().mockResolvedValue([{ id: "1", name: "João", status: "active", commission_percentage: 0 }]);
    m.servicesList.mockReset().mockResolvedValue([{ id: "s", name: "Corte", price: 40, duration_minutes: 30, category: "corte", is_active: true }]);
    m.patch.mockReset().mockResolvedValue({});
    m.start.mockReset().mockResolvedValue({ status: "connecting", pairingCode: "ABCD1234" });
    m.status.mockReset().mockResolvedValue({ status: "connecting", connected: false });
    m.copyAndOpen.mockReset().mockResolvedValue({ copied: true });
  });

  it("intro mostra as duas escolhas", () => {
    renderFlow();
    expect(screen.getByText("Vamos deixar sua barbearia pronta")).toBeInTheDocument();
    expect(screen.getByText("Configurar passo a passo")).toBeInTheDocument();
    expect(screen.getByText("Falar com uma IA")).toBeInTheDocument();
  });

  it("Essencial: 4 etapas, sem conexão do WhatsApp", async () => {
    m.profile.billing_plan = "essential";
    renderFlow();
    await goThroughToHoursEnd();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
    expect(screen.getByRole("button", { name: "Concluir" })).toBeInTheDocument();
    expect(screen.queryByText("Conecte o WhatsApp")).not.toBeInTheDocument();
  });

  it("Pro: chega ao pareamento e o botão copia e abre", async () => {
    m.profile.billing_plan = "pro";
    renderFlow();
    await goThroughToHoursEnd();
    await next();
    await screen.findByText("Conecte o WhatsApp");
    fireEvent.click(screen.getByRole("button", { name: "Gerar código" }));
    expect(await screen.findByTestId("pairing-code")).toHaveTextContent("ABCD1234");
    expect(m.start).toHaveBeenCalledWith("5545999999999");
    fireEvent.click(screen.getByRole("button", { name: /Copiar código e abrir WhatsApp/ }));
    await waitFor(() => expect(m.copyAndOpen).toHaveBeenCalledWith("ABCD1234"));
    expect(await screen.findByText("Código copiado!")).toBeInTheDocument();
  });
});

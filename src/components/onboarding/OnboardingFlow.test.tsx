import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";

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
import { OnboardingGate } from "./OnboardingGate";
import { ONBOARDING_TRIGGER_KEY, isOnboardingDismissed, isOnboardingDone } from "@/lib/onboarding-flow";

function renderFlow(onFinish = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/app/dashboard"]}>
        <Routes>
          <Route path="/app/dashboard" element={<OnboardingFlow onFinish={onFinish} />} />
          <Route path="/app/inteligencia" element={<div>tela-inteligencia</div>} />
        </Routes>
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
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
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

  it("WhatsApp é obrigatório: sem número válido não avança e não há opção de pular", async () => {
    m.shopGet.mockResolvedValue({ id: "b1", name: "X" });
    renderFlow();
    fireEvent.click(screen.getByText("Configurar passo a passo"));
    const input = await screen.findByLabelText("WhatsApp da barbearia");
    expect(input).toBeRequired();
    expect(screen.getByRole("button", { name: "Continuar" })).toBeDisabled();
    fireEvent.change(input, { target: { value: "4599" } });
    expect(screen.getByRole("button", { name: "Continuar" })).toBeDisabled();
    expect(screen.queryByText(/pular|depois/i)).not.toBeInTheDocument();
    fireEvent.change(input, { target: { value: "45999999999" } });
    expect(screen.getByRole("button", { name: "Continuar" })).toBeEnabled();
  });

  it("Pro: na conexão o Concluir fica bloqueado até conectar, mas há saída clara (Conectar depois e X)", async () => {
    m.profile.billing_plan = "pro";
    const onFinish = vi.fn();
    renderFlow(onFinish);
    await goThroughToHoursEnd();
    await next();
    await screen.findByText("Conecte o WhatsApp");
    expect(screen.getByRole("button", { name: "Concluir" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Fechar e conectar depois" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Conectar depois" }));
    expect(onFinish).toHaveBeenCalledTimes(1);
    // Não marca como concluído: o checklist do painel continua pendente para retomar.
    expect(isOnboardingDone("b1")).toBe(false);
    expect(isOnboardingDismissed("b1")).toBe(true);
  });

  it("Pro: o X da etapa de conexão também encerra o setup", async () => {
    m.profile.billing_plan = "pro";
    const onFinish = vi.fn();
    renderFlow(onFinish);
    await goThroughToHoursEnd();
    await next();
    await screen.findByText("Conecte o WhatsApp");
    fireEvent.click(screen.getByRole("button", { name: "Fechar e conectar depois" }));
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it("Pro: ao conectar, reexibe o vídeo, mostra a tela de sucesso e leva à Inteligência", async () => {
    m.profile.billing_plan = "pro";
    const onFinish = vi.fn();
    renderFlow(onFinish);
    await goThroughToHoursEnd();
    await next();
    await screen.findByText("Conecte o WhatsApp");
    m.status.mockResolvedValue({ status: "connected", connected: true });
    fireEvent.click(screen.getByRole("button", { name: "Gerar código" }));
    await screen.findByTestId("pairing-code");
    // Polling de 3s do status do pareamento.
    const intro = await screen.findByTestId("loading-intro", {}, { timeout: 4500 });
    expect(intro).toBeInTheDocument();
    expect(localStorage.getItem("navalhia_intro_seen")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Pular" }));
    expect(await screen.findByTestId("whatsapp-connected-success")).toBeInTheDocument();
    expect(screen.getByText("WhatsApp conectado!")).toBeInTheDocument();
    expect(localStorage.getItem("navalhia_onboarding_done:b1")).toBe("1");
    fireEvent.click(screen.getByRole("button", { name: "Ir para Inteligência" }));
    expect(await screen.findByText("tela-inteligencia")).toBeInTheDocument();
    expect(onFinish).toHaveBeenCalled();
  }, 10000);

  it("horários: grade de 7 dias e campos Abre/Fecha lado a lado sem vazar", async () => {
    renderFlow();
    await goThroughToHoursEnd();
    const group = screen.getByRole("group", { name: "Dias de funcionamento" });
    expect(group.className).toContain("grid-cols-7");
    const times = document.querySelectorAll('input[type="time"]');
    expect(times).toHaveLength(2);
    times.forEach((t) => expect(t.className).toMatch(/min-w-0/));
  });

  it("'Agora não' persiste: remontar o gate (recarregar/navegar) não reabre o overlay", async () => {
    sessionStorage.setItem(ONBOARDING_TRIGGER_KEY, "1");
    const renderGate = () => {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      return render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={["/app/inteligencia"]}>
            <OnboardingGate />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    };
    const first = renderGate();
    expect(screen.getByText("Vamos deixar sua barbearia pronta")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Agora não" }));
    expect(screen.queryByText("Vamos deixar sua barbearia pronta")).not.toBeInTheDocument();
    first.unmount();

    renderGate();
    expect(screen.queryByText("Vamos deixar sua barbearia pronta")).not.toBeInTheDocument();
    expect(isOnboardingDone("b1")).toBe(false);
  });

  it("depois de 'Agora não', a retomada pelo checklist (OnboardingFlow direto) ainda abre o fluxo", () => {
    localStorage.setItem("navalhia_onboarding_dismissed:b1", "1");
    renderFlow();
    expect(screen.getByText("Vamos deixar sua barbearia pronta")).toBeInTheDocument();
    expect(screen.getByText("Configurar passo a passo")).toBeInTheDocument();
  });
});

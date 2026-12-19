import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import Fidelidade from "./Fidelidade";

const grant = (id: string, status: string, name: string) => ({
  id,
  barbershop_id: "b",
  client_id: `c-${id}`,
  client_name: name,
  client_phone: "(45) 99999-0000",
  reward_id: null,
  reward_name: "Corte grátis",
  reward_type: "service_free",
  discount_value: null,
  service_id: null,
  service_name: null,
  points_spent: 0,
  status,
  source: "manual",
  notes: null,
  granted_by: null,
  granted_at: "2026-12-01T12:00:00.000Z",
  redeemed_at: null,
  expires_at: null,
});

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    loyaltyApi: {
      stats: vi.fn(() =>
        Promise.resolve({
          clients_with_points: 12,
          points_distributed_this_month: 340,
          redemptions_this_month: 5,
          service_redemptions_this_month: 2,
          redeemed_grants_this_month: 3,
          active_rewards_count: 2,
          total_rewards_count: 4,
          available_grants_count: 7,
          total_grants_count: 9,
        }),
      ),
      rewards: vi.fn(() => Promise.resolve([])),
      grants: vi.fn(() =>
        Promise.resolve([
          grant("1", "available", "Ana"),
          grant("2", "available", "Bruno"),
          grant("3", "redeemed", "Carla"),
          grant("4", "canceled", "Davi"),
        ]),
      ),
      ranking: vi.fn(() => Promise.resolve([])),
      serviceRewards: vi.fn(() => Promise.resolve([])),
      redemptions: vi.fn(() => Promise.resolve([])),
    },
    clientsApi: { list: vi.fn(() => Promise.resolve([])) },
    servicesApi: { list: vi.fn(() => Promise.resolve([])) },
  };
});

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <Fidelidade />
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

describe("Fidelidade", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 19, 10, 0, 0));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("renderiza abas, ações e KPIs", async () => {
    renderPage();
    expect(screen.getByRole("tab", { name: "Prêmios atribuídos" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Catálogo de prêmios" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Ranking/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Atribuir prêmio/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Novo prêmio/ })).toBeInTheDocument();

    expect(await screen.findByText("Prêmios ativos")).toBeInTheDocument();
    expect(screen.getByText("de 4 no catálogo")).toBeInTheDocument();
    expect(screen.getByText("Aguardando resgate")).toBeInTheDocument();
    expect(screen.getByText("3 prêmios · 2 serviços")).toBeInTheDocument();
    expect(screen.getByText("+340 pts distribuídos no mês")).toBeInTheDocument();
  });

  it("mostra contagens nos filtros de status", async () => {
    renderPage();
    expect(await screen.findByRole("button", { name: "Todos (4)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Disponíveis (2)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Resgatados (1)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Expirados (0)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancelados (1)" })).toBeInTheDocument();
    const cards = screen.getAllByText("Corte grátis");
    expect(cards).toHaveLength(4);
    expect(within(document.body).getAllByText("Marcar como resgatado", { exact: false })).toHaveLength(2);
  });
});

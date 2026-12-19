import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { NotificationsReport } from "./NotificationsReport";

const listScheduledMessages = vi.fn();
vi.mock("@/lib/api", () => ({
  integrationsApi: { listScheduledMessages: (...a: unknown[]) => listScheduledMessages(...a) },
  reportsApi: {
    mvpMetrics: () =>
      Promise.resolve({ reminders: { sent: 7, failed: 1, skipped: 2 }, followUps: { sent: 3, failed: 0, skipped: 0 } }),
  },
  clientsApi: { get: vi.fn() },
}));
vi.mock("@/components/clients/ClientDrawer", () => ({ ClientDrawer: () => null }));

function renderIt() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <NotificationsReport />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("NotificationsReport", () => {
  beforeEach(() => listScheduledMessages.mockReset());

  it("mostra métricas e histórico", async () => {
    listScheduledMessages.mockResolvedValue([
      { id: "1", type: "reminder_24h", to_phone: "1", status: "sent", run_after: "2026-01-01T10:00:00Z", created_at: "2026-01-01T09:00:00Z", client_name: "Carlos Silva" },
    ]);
    renderIt();
    expect(await screen.findByText("Carlos Silva")).toBeTruthy();
    expect(screen.getByText("Enviada")).toBeTruthy();
    expect(await screen.findByText("7")).toBeTruthy();
    expect(listScheduledMessages.mock.calls[0][0].type).toContain("reactivation");
  });

  it("mostra estado vazio", async () => {
    listScheduledMessages.mockResolvedValue([]);
    renderIt();
    await waitFor(() => expect(screen.getByText("Nenhuma notificação")).toBeTruthy());
  });
});

import { describe, expect, it, vi } from "vitest";
import { render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const list = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, appointmentsApi: { ...actual.appointmentsApi, list } };
});

import { dashboardAppointmentsKey, useDashboardAppointments } from "./use-dashboard-appointments";
import { AppointmentsList } from "@/components/dashboard/AppointmentsList";
import { RankingCard } from "@/components/dashboard/RankingCard";

const range = { from: new Date(2026, 11, 1), to: new Date(2026, 11, 31) };

function DashboardProbe() {
  useDashboardAppointments(range, { refetchInterval: 5000 });
  return null;
}

describe("useDashboardAppointments", () => {
  it("Dashboard + AppointmentsList + RankingCard fazem 1 única chamada no carregamento", async () => {
    list.mockReset().mockResolvedValue([]);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DashboardProbe />
          <AppointmentsList range={range} />
          <RankingCard range={range} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(list).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(list).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenCalledWith({ from: "2026-12-01", to: "2026-12-31" });
  });

  it("queryKey padronizada: período e dia caem na mesma família 'appointments/dashboard'", () => {
    expect(dashboardAppointmentsKey(range)).toEqual(["appointments", "dashboard", "2026-12-01", "2026-12-31"]);
    expect(dashboardAppointmentsKey(null, "2026-12-18")).toEqual(["appointments", "dashboard", "2026-12-18", "2026-12-18"]);
  });
});

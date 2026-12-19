import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AppIndexRedirect } from "./AppIndexRedirect";

const auth = vi.hoisted(() => ({ profile: { barbershop_id: "b1", billing_plan: "pro" } as unknown }));
const api = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ profile: auth.profile }) }));
vi.mock("@/lib/api", () => ({ whatsappApi: { get: api.get } }));

function renderIndex() {
  const qc = new QueryClient();
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/app"]}>
        <Routes>
          <Route path="/app" element={<AppIndexRedirect />} />
          <Route path="/app/inteligencia" element={<div>INTEL</div>} />
          <Route path="/app/dashboard" element={<div>DASH</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("AppIndexRedirect", () => {
  beforeEach(() => {
    localStorage.clear();
    api.get.mockReset();
    auth.profile = { barbershop_id: "b1", billing_plan: "pro" };
  });

  it("conectado -> inteligencia", async () => {
    api.get.mockResolvedValue({ connected: true });
    renderIndex();
    await waitFor(() => expect(screen.getByText("INTEL")).toBeInTheDocument());
  });

  it("nao conectado -> dashboard", async () => {
    api.get.mockResolvedValue({ connected: false });
    renderIndex();
    await waitFor(() => expect(screen.getByText("DASH")).toBeInTheDocument());
  });

  it("erro -> dashboard", async () => {
    api.get.mockRejectedValue(new Error("x"));
    renderIndex();
    await waitFor(() => expect(screen.getByText("DASH")).toBeInTheDocument());
  });

  it("plano essential -> dashboard sem consultar", async () => {
    auth.profile = { barbershop_id: "b1", billing_plan: "essential" };
    renderIndex();
    await waitFor(() => expect(screen.getByText("DASH")).toBeInTheDocument());
    expect(api.get).not.toHaveBeenCalled();
  });
});

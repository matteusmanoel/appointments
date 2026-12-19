import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

const createAppointment = vi.fn();
vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  publicApi: {
    getBarbershop: vi.fn(async () => ({ name: "Barbearia Teste", slug: "teste", phone: "11999990000" })),
    getServices: vi.fn(async () => [{ id: "s1", name: "Corte", price: 40, duration_minutes: 30 }]),
    getBarbers: vi.fn(async () => [{ id: "b1", name: "João", schedule: null }]),
    getAvailability: vi.fn(async () => []),
    createAppointment: (...a: unknown[]) => createAppointment(...a),
  },
}));

import PublicBooking from "./PublicBooking";
import { ApiError } from "@/lib/api";

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/b/teste"]}>
        <Routes>
          <Route path="/b/:slug" element={<PublicBooking />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function goToLastStep() {
  fireEvent.click(await screen.findByRole("button", { name: "Começar" }));
  fireEvent.click(await screen.findByText("Corte"));
  fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
  fireEvent.click(await screen.findByText("João"));
  fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
  fireEvent.click(await screen.findByRole("button", { name: "10:00" }));
  fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
  fireEvent.change(await screen.findByPlaceholderText(/Seu nome|Nome/i), { target: { value: "Cliente Teste" } });
  fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
  fireEvent.change(await screen.findByPlaceholderText("(11) 98765-4321"), { target: { value: "11987654321" } });
}


describe("PublicBooking: envio recusado pelo backend não fica preso no último passo", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 16, 6, 0, 0));
    createAppointment.mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it("telefone que o backend recusaria é barrado antes do envio, com mensagem clara", async () => {
    renderPage();
    await goToLastStep();
    fireEvent.change(screen.getByPlaceholderText("(11) 98765-4321"), { target: { value: "05987654321" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/DDD inválido/);
    expect(createAppointment).not.toHaveBeenCalled();
  });

  it("dia fechado (400 do backend) volta para o passo de horário com aviso", async () => {
    createAppointment.mockRejectedValueOnce(new ApiError("Barbearia fechada nesta data", 400));
    renderPage();
    await goToLastStep();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    await screen.findByText(/fechada nesse dia/);
    expect(screen.queryByRole("button", { name: "Confirmar" })).toBeNull();
  });

  it("400 'Invalid body' mostra o motivo em português, não o texto cru", async () => {
    createAppointment.mockRejectedValueOnce(
      new ApiError("Invalid body", 400, { details: { fieldErrors: { client_phone: ["Telefone inválido: DDD inválido"] } } }),
    );
    renderPage();
    await goToLastStep();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/DDD inválido/);
    expect(screen.queryByText("Invalid body")).toBeNull();
  });
});

import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Client } from "@/lib/api";

const update = vi.fn();
vi.mock("@/lib/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/api")>()),
  clientsApi: { update: (...a: unknown[]) => update(...a) },
}));
vi.mock("@/lib/toast-helpers", () => ({ toastSuccess: vi.fn(), toastError: vi.fn() }));

import { ConfirmNameSheet } from "./ConfirmNameSheet";

function setup(partial: Partial<Client> = {}) {
  const onOpenChange = vi.fn();
  const client = { id: "c1", name: "Cliente 9999", phone: "5545999990000", whatsapp_contact_name: "João Silva", ...partial } as Client;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ConfirmNameSheet client={client} open onOpenChange={onOpenChange} />
    </QueryClientProvider>,
  );
  return { onOpenChange };
}

describe("ConfirmNameSheet", () => {
  beforeEach(() => update.mockReset().mockResolvedValue({}));

  it("usa o nome do WhatsApp e confirma com name_confirmed", async () => {
    const { onOpenChange } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Usar nome do WhatsApp" }));
    expect(screen.getByLabelText("Nome no sistema")).toHaveValue("João Silva");
    fireEvent.click(screen.getByRole("button", { name: "Confirmar nome" }));
    await waitFor(() => expect(update).toHaveBeenCalledWith("c1", { name: "João Silva", name_confirmed: true }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it("mostra fallback quando o nome do WhatsApp é inválido", () => {
    setup({ whatsapp_contact_name: "+55 45 99999-0000" });
    expect(screen.getByText("Nome do WhatsApp indisponível")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Usar nome do WhatsApp" })).toBeNull();
  });

  it("valida nome vazio sem chamar a API",  () => {
    setup();
    fireEvent.change(screen.getByLabelText("Nome no sistema"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar nome" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Informe o nome do cliente.");
    expect(update).not.toHaveBeenCalled();
  });
});

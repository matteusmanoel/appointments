import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { SubscriptionCard } from "./SubscriptionCard";

describe("SubscriptionCard", () => {
  it("mostra plano, preço e status ativo", () => {
    render(<SubscriptionCard plan="pro" onManage={vi.fn()} onUpgrade={vi.fn()} />);
    expect(screen.getByTestId("subscription-plan-name")).toHaveTextContent("Profissional");
    expect(screen.getByTestId("subscription-price")).toHaveTextContent("R$ 297/mês");
    expect(screen.getByTestId("subscription-status")).toHaveTextContent("Ativa");
  });
  it("deriva status de billing_alert", () => {
    const { rerender } = render(
      <SubscriptionCard plan="essential" billingAlert={{ level: "grace", message: "x", ends_at: null }} onManage={vi.fn()} onUpgrade={vi.fn()} />,
    );
    expect(screen.getByTestId("subscription-status")).toHaveTextContent("Pagamento pendente");
    rerender(<SubscriptionCard plan="essential" billingAlert={{ level: "blocked", message: "x", ends_at: null }} onManage={vi.fn()} onUpgrade={vi.fn()} />);
    expect(screen.getByTestId("subscription-status")).toHaveTextContent("Bloqueada");
  });
  it("botão do portal chama o handler", () => {
    const onManage = vi.fn();
    render(<SubscriptionCard plan="essential" onManage={onManage} onUpgrade={vi.fn()} />);
    fireEvent.click(screen.getByTestId("manage-subscription"));
    expect(onManage).toHaveBeenCalledTimes(1);
  });
  it("upgrade chama handler e some no Premium", () => {
    const onUpgrade = vi.fn();
    const { rerender } = render(<SubscriptionCard plan="essential" onManage={vi.fn()} onUpgrade={onUpgrade} />);
    fireEvent.click(screen.getByTestId("upgrade-plan"));
    expect(onUpgrade).toHaveBeenCalledTimes(1);
    rerender(<SubscriptionCard plan="premium" onManage={vi.fn()} onUpgrade={onUpgrade} />);
    expect(screen.queryByTestId("upgrade-plan")).toBeNull();
    expect(screen.getByTestId("subscription-price")).toHaveTextContent("R$ 449/mês");
  });
});

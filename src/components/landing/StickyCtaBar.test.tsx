import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { StickyCtaBar } from "./StickyCtaBar";

describe("StickyCtaBar", () => {
  it("não usa truncate nos textos (cabe em 390px) e dispara o CTA", () => {
    const onCta = vi.fn();
    render(<StickyCtaBar onCtaClick={onCta} />);
    const bar = screen.getByTestId("lp-sticky-cta");
    expect(bar.querySelector(".truncate")).toBeNull();
    expect(screen.getByText("Atendente 24h no WhatsApp")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Quero meu atendente 24h" }));
    expect(onCta).toHaveBeenCalledTimes(1);
  });
});

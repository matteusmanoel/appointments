import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CheckoutErrorAlert } from "./CheckoutErrorAlert";
import { CHECKOUT_FALLBACK_ERROR } from "@/lib/checkout-validation";

describe("erro do checkout", () => {
  it("a mensagem padrão traz o número novo como link e o horário", () => {
    render(<CheckoutErrorAlert message={CHECKOUT_FALLBACK_ERROR} />);
    const link = screen.getByRole("link", { name: "(45) 98843-2998" });
    expect(link.getAttribute("href")).toContain("https://wa.me/5545988432998");
    expect(screen.getByRole("alert").textContent).toMatch(/segunda a sexta, das 7h às 20h/);
    expect(screen.getByRole("alert").textContent).not.toContain("98823-0845");
  });

  it("outra mensagem em português não ganha link", () => {
    render(<CheckoutErrorAlert message="Já existe uma conta com este e-mail." />);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByRole("alert").textContent).toBe("Já existe uma conta com este e-mail.");
  });
});

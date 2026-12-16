import type { ReactElement } from "react";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Privacidade from "./Privacidade";
import Termos from "./Termos";
import Cancelamento from "./Cancelamento";
import { SiteFooter } from "@/components/SiteFooter";

const FORBIDDEN = ["RASCUNHO", "98823-0845", "5545988230845", "9949-7215", "navalhia.com.br/termos", "[CNPJ]", "[RAZÃO SOCIAL]", "mateusmferreira123@gmail.com", "mateusmanoelfr@gmail.com"];

function textOf(ui: ReactElement): string {
  const { container } = render(<MemoryRouter>{ui}</MemoryRouter>);
  return container.textContent ?? "";
}

describe("páginas legais publicadas", () => {
  it("a privacidade nomeia o controlador, o encarregado titular e o marketing já tratado no código", () => {
    const text = textOf(<Privacidade />);
    for (const term of [
      "MATEUS MANOEL FERREIRA 07784213921",
      "43.317.136/0001-32",
      "contato@navalhia.com",
      "(45) 98843-2998",
      "Mateus Manoel Ferreira",
      "16 de dezembro de 2026",
      "Meta Platforms",
      "TikTok",
      "Stripe",
      "OpenAI",
      "utm_source",
      "fbclid",
      "Transferência internacional",
      "art. 33",
      "90 dias",
      "Como mudar ou revogar",
      "Cookies",
    ]) {
      expect(text).toContain(term);
    }
    expect(screen.queryByRole("note")).toBeNull();
    for (const banned of FORBIDDEN) expect(text).not.toContain(banned);
  });

  it("os termos descrevem os três planos, o aviso do WhatsApp e o foro do consumidor", () => {
    const text = textOf(<Termos />);
    for (const term of ["R$ 147/mês", "R$ 297/mês", "R$ 449/mês", "3.000 respostas", "6.000 respostas", "não possui integração oficial", "domicílio do consumidor", "16 de dezembro de 2026"]) {
      expect(text).toContain(term);
    }
    expect(screen.getByRole("link", { name: "Política de Cancelamento e Reembolso" }).getAttribute("href")).toBe("/cancelamento");
    expect(text).not.toContain("R$ 39");
    for (const banned of FORBIDDEN) expect(text).not.toContain(banned);
  });

  it("o cancelamento traz os 7 dias do CDC e o portal do Stripe, sem reembolso proporcional inventado", () => {
    const text = textOf(<Cancelamento />);
    for (const term of ["7 dias", "art. 49", "Stripe", "Gerenciar assinatura", "não é devolvido em parte", "(45) 98843-2998"]) {
      expect(text).toContain(term);
    }
    const links = screen.getAllByRole("link", { name: /WhatsApp \(45\) 98843-2998/ });
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) expect(link.getAttribute("href")).toContain("wa.me/5545988432998");
    for (const banned of FORBIDDEN) expect(text).not.toContain(banned);
  });
});

describe("rodapé do fornecedor", () => {
  it("mostra CNPJ, endereço, e-mail, suporte e as três rotas", () => {
    render(
      <MemoryRouter>
        <SiteFooter />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "Termos de Uso" }).getAttribute("href")).toBe("/termos");
    expect(screen.getByRole("link", { name: "Política de Privacidade" }).getAttribute("href")).toBe("/privacidade");
    expect(screen.getByRole("link", { name: "Cancelamento e reembolso" }).getAttribute("href")).toBe("/cancelamento");
    const text = screen.getByTestId("site-footer").textContent ?? "";
    expect(text).toContain("43.317.136/0001-32");
    expect(text).toContain("Av. Engenheiro Hildemar Leite Franca, 493");
    expect(text).toContain("contato@navalhia.com");
    expect(text).not.toContain("9949-7215");
    expect(text).not.toContain("98823-0845");
  });
});

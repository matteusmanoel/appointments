import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Radix (checkbox/dialog) usa ResizeObserver, ausente no jsdom.
vi.hoisted(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

const createCheckout = vi.fn(async () => ({ url: "https://checkout.example/s" }));
vi.mock("@/lib/api", () => ({
  billingApi: { createCheckout: (...a: unknown[]) => (createCheckout as (...x: unknown[]) => unknown)(...a), createEmbeddedCheckout: vi.fn() },
}));

import { CheckoutModal } from "./CheckoutModal";
import { WHATSAPP_RISK_NOTICE_TEXT, WHATSAPP_RISK_NOTICE_VERSION, WHATSAPP_RISK_REQUIRED_MESSAGE } from "@/lib/whatsapp-risk-notice";

function fillAndReachPlan() {
  fireEvent.change(document.getElementById("checkout-email")!, { target: { value: "dono@example.test" } });
  fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
  fireEvent.change(document.getElementById("checkout-phone")!, { target: { value: "45999990000" } });
  fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
  fireEvent.change(document.getElementById("checkout-name")!, { target: { value: "Barbearia Teste" } });
  fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
}

describe("CheckoutModal: aceite do aviso do WhatsApp antes de pagar", () => {
  beforeEach(() => {
    createCheckout.mockClear();
    Object.defineProperty(window, "location", { value: { href: "" }, writable: true });
  });

  it("mostra o aviso na íntegra e a caixa desmarcada; o botão de pagar NÃO fica desativado (o motivo aparece ao clicar)", () => {
    render(<CheckoutModal open onOpenChange={() => {}} />);
    fillAndReachPlan();
    expect(screen.getByTestId("whatsapp-risk-notice").textContent).toContain(WHATSAPP_RISK_NOTICE_TEXT);
    expect(screen.getByTestId("whatsapp-risk-notice").querySelector("a")?.getAttribute("href")).toBe("/termos");
    expect(screen.getByRole("button", { name: "Voltar" })).toBeTruthy();
    expect(screen.getByTestId("checkout-progress")).toBeTruthy();
    const box = screen.getByRole("checkbox");
    expect(box.getAttribute("aria-checked")).toBe("false");
    expect((screen.getByRole("button", { name: /Ir para pagamento/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("clicar em pagar sem aceitar mostra a mensagem, leva o foco à caixa e não envia nada", async () => {
    render(<CheckoutModal open onOpenChange={() => {}} />);
    fillAndReachPlan();
    fireEvent.click(screen.getByRole("button", { name: /Ir para pagamento/ }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(WHATSAPP_RISK_REQUIRED_MESSAGE));
    expect(document.activeElement).toBe(document.getElementById("whatsapp_risk"));
    expect(createCheckout).not.toHaveBeenCalled();
  });

  it("e-mail vazio segura o foco no passo atual; no plano, marcar a caixa limpa o aviso", async () => {
    render(<CheckoutModal open onOpenChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById("checkout-email")));
    expect(screen.queryByRole("checkbox")).toBeNull();
    fillAndReachPlan();
    fireEvent.click(screen.getByRole("button", { name: /Ir para pagamento/ }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(WHATSAPP_RISK_REQUIRED_MESSAGE));
    fireEvent.click(screen.getByRole("checkbox"));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(createCheckout).not.toHaveBeenCalled();
  });

  it("sem marcar não envia nada ao servidor (nem forçando o submit do formulário)", async () => {
    render(<CheckoutModal open onOpenChange={() => {}} />);
    fillAndReachPlan();
    fireEvent.submit(document.querySelector("form")!);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/aceite do aviso/i));
    expect(createCheckout).not.toHaveBeenCalled();
  });

  it("marcando a caixa envia o aceite com a versão do texto", async () => {
    render(<CheckoutModal open onOpenChange={() => {}} />);
    fillAndReachPlan();
    fireEvent.click(screen.getByRole("checkbox"));
    const btn = screen.getByRole("button", { name: /Ir para pagamento/ }) as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
    fireEvent.click(btn);
    await waitFor(() => expect(createCheckout).toHaveBeenCalledTimes(1));
    expect(createCheckout).toHaveBeenCalledWith(
      expect.objectContaining({ whatsapp_risk_accepted: true, whatsapp_risk_notice_version: WHATSAPP_RISK_NOTICE_VERSION, email: "dono@example.test" }),
    );
  });

  it("desmarcar de novo volta a exigir o aceite ao clicar", async () => {
    render(<CheckoutModal open onOpenChange={() => {}} />);
    fillAndReachPlan();
    const box = screen.getByRole("checkbox");
    fireEvent.click(box);
    fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: /Ir para pagamento/ }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/aceite do aviso/i));
    expect(createCheckout).not.toHaveBeenCalled();
  });

  it("Tab sai do campo de e-mail sem ser recapturado", async () => {
    render(<CheckoutModal open onOpenChange={() => {}} />);
    const email = document.getElementById("checkout-email") as HTMLInputElement;
    await waitFor(() => expect(document.activeElement).toBe(email));
    // espera o rAF de autofocus do passo (não é a armadilha de onBlur)
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

    const advance = screen.getByRole("button", { name: "Avançar" });
    fireEvent.keyDown(email, { key: "Tab" });
    fireEvent.blur(email, { relatedTarget: advance });
    advance.focus();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    expect(document.activeElement).toBe(advance);

    email.focus();
    const heading = screen.getByRole("heading", { name: /Qual é o seu e-mail/i });
    heading.setAttribute("tabindex", "-1");
    fireEvent.blur(email, { relatedTarget: heading });
    heading.focus();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    expect(document.activeElement).toBe(heading);
  });

  it("erro de aceite é visível (não sr-only)", async () => {
    render(<CheckoutModal open onOpenChange={() => {}} />);
    fillAndReachPlan();
    fireEvent.click(screen.getByRole("button", { name: /Ir para pagamento/ }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(WHATSAPP_RISK_REQUIRED_MESSAGE);
    expect(alert.className).not.toMatch(/\bsr-only\b/);
    expect(alert.className).toMatch(/text-red-400/);
  });

  it("clicar em Avançar passa da etapa de e-mail para telefone", () => {
    render(<CheckoutModal open onOpenChange={() => {}} />);
    fireEvent.change(document.getElementById("checkout-email")!, { target: { value: "dono@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Avançar" }));
    expect(document.getElementById("checkout-phone")).toBeTruthy();
    expect(document.getElementById("checkout-email")).toBeNull();
  });

  it("no painel, com a conta conhecida, abre direto nos planos e marca o plano em uso", async () => {
    render(
      <CheckoutModal
        open
        onOpenChange={() => {}}
        initialPlan="pro"
        account={{
          email: "dono@example.test",
          phone: "45999990000",
          barbershopName: "Navalha do João",
          currentPlan: "essential",
        }}
      />,
    );
    const planRadio = (label: string) =>
      screen.getAllByRole("radio").find((el) => el.querySelector(".font-display")?.textContent === label);

    expect(document.getElementById("checkout-email")).toBeNull();
    expect(document.getElementById("checkout-phone")).toBeNull();
    expect(document.getElementById("checkout-name")).toBeNull();
    const essential = planRadio("Essencial");
    expect(essential?.textContent).toContain("Plano atual");
    expect(essential?.getAttribute("aria-checked")).toBe("false");
    expect(planRadio("Profissional")?.getAttribute("aria-checked")).toBe("true");

    fireEvent.click(essential!);
    const currentButton = screen.getByRole("button", { name: "Plano atual" }) as HTMLButtonElement;
    expect(currentButton.disabled).toBe(true);
    fireEvent.click(currentButton);
    expect(createCheckout).not.toHaveBeenCalled();

    fireEvent.click(planRadio("Profissional")!);
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: /Ir para pagamento/ }));
    await waitFor(() => expect(createCheckout).toHaveBeenCalledTimes(1));
    expect(createCheckout).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "dono@example.test",
        phone: "45999990000",
        barbershop_name: "Navalha do João",
        plan: "pro",
      }),
    );
  });

  it("no passo de planos o título fica visível (não sr-only) e o selo do Profissional é Recomendado", () => {
    render(<CheckoutModal open onOpenChange={() => {}} />);
    fillAndReachPlan();
    const header = screen.getByTestId("checkout-step-header");
    expect(header.className).not.toMatch(/sr-only/);
    expect(header.className).toContain("max-md:pr-12");
    expect(screen.getByRole("heading", { name: "Selecione o plano." })).toBeTruthy();
    expect(screen.getByText("Recomendado")).toBeTruthy();
    expect(screen.queryByText("Mais escolhido")).toBeNull();
  });

  it("Continuar fica no rodapé, sem a classe que escondia o botão no celular", () => {
    render(<CheckoutModal open onOpenChange={() => {}} />);
    const button = screen.getByTestId("checkout-continue");
    expect(button.textContent).toMatch(/Continuar/);
    const rowClass = button.parentElement?.className.split(/\s+/) ?? [];
    expect(rowClass).not.toContain("hidden");
    expect(rowClass).toContain("flex");
  });

  it("409 de e-mail já cadastrado aponta para o login", async () => {
    createCheckout.mockRejectedValueOnce(
      Object.assign(new Error("Este e-mail já possui uma conta ativa. Faça login ou recupere sua senha."), { status: 409 }),
    );
    render(
      <MemoryRouter>
        <CheckoutModal open onOpenChange={() => {}} />
      </MemoryRouter>,
    );
    fillAndReachPlan();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: /Ir para pagamento/ }));
    const link = await screen.findByRole("link", { name: "Fazer login" });
    expect(link.getAttribute("href")).toBe("/login");
    expect(screen.getByText(/já possui uma conta ativa/)).toBeTruthy();
  });

  it("tocar no texto do aviso marca o aceite; o link dos termos não marca", () => {
    render(<CheckoutModal open onOpenChange={() => {}} />);
    fillAndReachPlan();
    const box = screen.getByRole("checkbox");
    expect(box.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: /Li e aceito os/ }));
    expect(box.getAttribute("aria-checked")).toBe("true");
    const terms = screen.getByTestId("whatsapp-risk-notice").querySelector("a");
    expect(terms).toBeTruthy();
    fireEvent.click(terms!);
    expect(box.getAttribute("aria-checked")).toBe("true");
  });
});

describe("CheckoutModal: botão de fechar", () => {
  it("exibe um único botão Fechar que chama onOpenChange(false)", () => {
    const onOpenChange = vi.fn();
    render(<CheckoutModal open onOpenChange={onOpenChange} />);
    const buttons = screen.getAllByRole("button", { name: "Fechar" });
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0]);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

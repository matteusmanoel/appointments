import { describe, it, expect } from "vitest";
import {
  validateCheckoutForm,
  validateCheckoutField,
  firstInvalidField,
  checkoutErrorMessage,
  CHECKOUT_FALLBACK_ERROR,
  CHECKOUT_FIELD_DOM_ID,
} from "./checkout-validation";
import { WHATSAPP_RISK_REQUIRED_MESSAGE } from "./whatsapp-risk-notice";

const ok = { barbershop_name: "Barbearia do João", cnpj: "", phone: "11987654321", email: "joao@email.com", whatsapp_risk_accepted: true };

describe("validação do checkout (botão nunca fica cinza sem motivo)", () => {
  it("formulário válido não tem erros; CNPJ é opcional", () => {
    expect(validateCheckoutForm(ok)).toEqual({});
    expect(validateCheckoutForm({ ...ok, cnpj: "12345678000190" })).toEqual({});
  });

  it("formulário vazio devolve uma mensagem por campo obrigatório e o primeiro inválido é o nome", () => {
    const errors = validateCheckoutForm({ barbershop_name: "", cnpj: "", phone: "", email: "", whatsapp_risk_accepted: false });
    expect(Object.keys(errors).sort()).toEqual(["barbershop_name", "email", "phone", "risk"]);
    expect(firstInvalidField(errors)).toBe("barbershop_name");
  });

  it("CNPJ incompleto e telefone sem DDD mostram mensagem clara", () => {
    expect(validateCheckoutField("cnpj", { ...ok, cnpj: "123456" })).toMatch(/14 dígitos/);
    expect(validateCheckoutField("phone", { ...ok, phone: "987654321" })).toMatch(/DDD/);
    expect(validateCheckoutField("email", { ...ok, email: "joao@email" })).toMatch(/inválido/i);
    expect(firstInvalidField(validateCheckoutForm({ ...ok, phone: "1", email: "x" }))).toBe("phone");
  });
});

describe("aceite do aviso de risco do WhatsApp faz parte da validação (botão nunca fica cinza sem motivo)", () => {
  it("formulário válido sem o aceite devolve a mensagem de aceite e o foco vai para a caixa", () => {
    const errors = validateCheckoutForm({ ...ok, whatsapp_risk_accepted: false });
    expect(errors).toEqual({ risk: WHATSAPP_RISK_REQUIRED_MESSAGE });
    expect(firstInvalidField(errors)).toBe("risk");
    expect(CHECKOUT_FIELD_DOM_ID.risk).toBe("whatsapp_risk");
    expect(validateCheckoutForm({ ...ok, whatsapp_risk_accepted: undefined })).toEqual({ risk: WHATSAPP_RISK_REQUIRED_MESSAGE });
  });
  it("o aceite é o último na ordem: campo inválido vem antes", () => {
    expect(firstInvalidField(validateCheckoutForm({ ...ok, phone: "1", whatsapp_risk_accepted: false }))).toBe("phone");
  });
});

describe("mensagens de erro do servidor", () => {
  it("texto técnico/inglês/vazio/longo vira a mensagem padrão", () => {
    for (const m of ["Internal Server Error", "Failed to fetch", "Invalid body", "", "Bad Gateway", "x".repeat(300), "ECONNRESET"]) {
      expect(checkoutErrorMessage(new Error(m))).toBe(CHECKOUT_FALLBACK_ERROR);
    }
    expect(checkoutErrorMessage("string solta")).toBe(CHECKOUT_FALLBACK_ERROR);
  });
  it("mensagem curta em português escrita para o usuário passa", () => {
    expect(checkoutErrorMessage(new Error("Já existe uma conta com este e-mail."))).toBe("Já existe uma conta com este e-mail.");
  });
  it("a mensagem padrão sugere o WhatsApp de suporte, com número e horário", () => {
    expect(CHECKOUT_FALLBACK_ERROR).toContain("(45) 98843-2998");
    expect(CHECKOUT_FALLBACK_ERROR).toMatch(/7h às 20h/);
    expect(CHECKOUT_FALLBACK_ERROR).not.toContain("98823-0845");
  });
});

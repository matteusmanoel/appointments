import { describe, expect, it } from "vitest";
import { getValidWhatsappName } from "./whatsapp-name";

describe("getValidWhatsappName", () => {
  it("aceita nomes comuns e remove espaços nas pontas", () => {
    expect(getValidWhatsappName("  João Silva ")).toBe("João Silva");
    expect(getValidWhatsappName("Zé 💈")).toBe("Zé 💈");
  });
  it("rejeita vazio, nulo e indefinido", () => {
    expect(getValidWhatsappName("")).toBeNull();
    expect(getValidWhatsappName("   ")).toBeNull();
    expect(getValidWhatsappName(null)).toBeNull();
    expect(getValidWhatsappName(undefined)).toBeNull();
  });
  it("rejeita URLs", () => {
    expect(getValidWhatsappName("https://exemplo.com/foto.jpg")).toBeNull();
    expect(getValidWhatsappName("HTTP://x.com")).toBeNull();
  });
  it("rejeita telefones (dígitos e símbolos)", () => {
    expect(getValidWhatsappName("+55 (45) 99999-0000")).toBeNull();
    expect(getValidWhatsappName("5545999990000")).toBeNull();
  });
});

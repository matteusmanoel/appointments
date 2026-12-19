import { describe, expect, it } from "vitest";
import { formatBRL, formatPhone } from "./format";

describe("formatBRL", () => {
  it("usa vírgula decimal e R$ no padrão pt-BR", () => {
    expect(formatBRL(30)).toBe("R$ 30,00");
    expect(formatBRL(45.5)).toBe("R$ 45,50");
    expect(formatBRL(1234.56)).toBe("R$ 1.234,56");
  });

  it("aceita string numérica da API e trata valores inválidos", () => {
    expect(formatBRL("30.00")).toBe("R$ 30,00");
    expect(formatBRL(null)).toBe("R$ 0,00");
    expect(formatBRL(undefined)).toBe("R$ 0,00");
    expect(formatBRL("abc")).toBe("R$ 0,00");
  });
});

describe("formatPhone", () => {
  it("formata celular com DDI 55", () => {
    expect(formatPhone("5545999990002")).toBe("(45) 99999-0002");
  });

  it("formata celular e fixo sem DDI", () => {
    expect(formatPhone("45999990002")).toBe("(45) 99999-0002");
    expect(formatPhone("4533334444")).toBe("(45) 3333-4444");
    expect(formatPhone("554533334444")).toBe("(45) 3333-4444");
  });

  it("mantém valores fora do padrão BR como vieram", () => {
    expect(formatPhone("+1 415 555 0100")).toBe("+1 415 555 0100");
    expect(formatPhone("")).toBe("");
    expect(formatPhone(null)).toBe("");
  });
});

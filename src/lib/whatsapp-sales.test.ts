import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveSalesWhatsAppNumber } from "@/lib/support-contact";
import { getWhatsAppSalesUrl, getWhatsAppSupportUrl } from "./whatsapp-sales";

describe("WhatsApp de suporte e vendas", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("sem variável, o botão e o suporte abrem o número novo", () => {
    vi.stubEnv("VITE_SALES_WHATSAPP_NUMBER", "");
    expect(getWhatsAppSalesUrl()).toContain("https://wa.me/5545988432998");
    expect(getWhatsAppSupportUrl()).toContain("https://wa.me/5545988432998");
    expect(getWhatsAppSalesUrl()).not.toContain("5545988230845");
    expect(getWhatsAppSupportUrl()).not.toContain("5545988230845");
  });

  it("placeholder e o suporte antigo não substituem o padrão; outro número explícito substitui só a venda", () => {
    expect(resolveSalesWhatsAppNumber("5511999999999")).toBe("5545988432998");
    expect(resolveSalesWhatsAppNumber("5545988230845")).toBe("5545988432998");
    expect(resolveSalesWhatsAppNumber("+55 (45) 98843-2998")).toBe("5545988432998");
    vi.stubEnv("VITE_SALES_WHATSAPP_NUMBER", "5511988887777");
    expect(getWhatsAppSalesUrl()).toContain("https://wa.me/5511988887777");
    expect(getWhatsAppSupportUrl()).toContain("https://wa.me/5545988432998");
  });
});

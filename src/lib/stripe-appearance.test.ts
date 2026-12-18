import { describe, expect, it } from "vitest";
import {
  EMBEDDED_CHECKOUT_SUPPORTS_APPEARANCE,
  NAVALHIA_BRAND,
  STRIPE_BRANDING_SETTINGS,
  hexToRgbTriplet,
} from "./stripe-appearance";

describe("stripe-appearance", () => {
  it("usa cores hex válidas na marca", () => {
    for (const v of Object.values(NAVALHIA_BRAND)) expect(v).toMatch(/^#[0-9A-Fa-f]{6}$/);
    expect(NAVALHIA_BRAND.primary).toBe("#6D28D9");
    expect(NAVALHIA_BRAND.accent).toBe("#8B5CF6");
    expect(NAVALHIA_BRAND.background).toBe("#0A0A0F");
  });
  it("branding_settings usa as cores da marca", () => {
    expect(STRIPE_BRANDING_SETTINGS.button_color).toBe(NAVALHIA_BRAND.primary);
    expect(STRIPE_BRANDING_SETTINGS.background_color).toBe(NAVALHIA_BRAND.background);
  });
  it("embedded checkout não suporta appearance no cliente", () => {
    expect(EMBEDDED_CHECKOUT_SUPPORTS_APPEARANCE).toBe(false);
  });
  it("hexToRgbTriplet converte e rejeita inválidos", () => {
    expect(hexToRgbTriplet("#6D28D9")).toBe("109 40 217");
    expect(hexToRgbTriplet("roxo")).toBeNull();
  });
});

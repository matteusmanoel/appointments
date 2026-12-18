import { describe, it, expect } from "vitest";
import { isRouteHidden, isIntegrationTabHidden, showInDevelopmentFeatures } from "./feature-flags";

describe("feature-flags (default: oculto em desenvolvimento)", () => {
  it("por padrão esconde rotas em desenvolvimento", () => {
    // VITE_SHOW_DEV_FEATURES não é "true" no ambiente de teste.
    expect(showInDevelopmentFeatures).toBe(false);
    expect(isRouteHidden("/app/whatsapp-interno")).toBe(true);
    expect(isRouteHidden("/app/planos")).toBe(true);
  });

  it("não esconde rotas prontas", () => {
    expect(isRouteHidden("/app/dashboard")).toBe(false);
    expect(isRouteHidden("/app/clientes")).toBe(false);
  });

  it("esconde tabs de Integrações em desenvolvimento e mantém as prontas", () => {
    expect(isIntegrationTabHidden("brain")).toBe(true);
    expect(isIntegrationTabHidden("preview")).toBe(true);
    expect(isIntegrationTabHidden("api-keys")).toBe(true);
    expect(isIntegrationTabHidden("connect")).toBe(false);
    expect(isIntegrationTabHidden("hours")).toBe(false);
    expect(isIntegrationTabHidden("notifications")).toBe(false);
  });
});

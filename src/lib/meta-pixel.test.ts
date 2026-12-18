import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_META_PIXEL_ID,
  getTrackingConfig,
  resetTrackingForTests,
  setConsent,
  setTrackingConfigForTests,
} from "./tracking";
import {
  getMetaPixelId,
  planFromContentName,
  trackInitiateCheckout,
  trackPageView,
  trackPurchase,
  trackViewContent,
} from "./meta-pixel";

type Call = unknown[];

function fbqCalls(): Call[] {
  const fbq = (window as unknown as { fbq?: { queue: Call[] } }).fbq;
  return fbq?.queue ?? [];
}

function events(name: string): Call[] {
  return fbqCalls().filter((c) => c[0] === "track" && c[1] === name);
}

function go(url: string) {
  window.history.replaceState({}, "", url);
}

describe("meta-pixel: helper tipado", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    resetTrackingForTests();
    document.head.innerHTML = "";
    go("/");
  });

  afterEach(() => {
    resetTrackingForTests();
    vi.unstubAllEnvs();
  });

  it("em teste/dev, sem VITE_META_PIXEL_ID, o pixel fica desligado", () => {
    expect(getTrackingConfig().metaPixelId).toBe("");
    expect(getMetaPixelId()).toBe("");
  });

  it("o ID padrão é o pixel da NavalhIA", () => {
    expect(DEFAULT_META_PIXEL_ID).toBe("1732309718312745");
  });

  it("sem consentimento, nenhum evento sai e nada é carregado", () => {
    setTrackingConfigForTests({ metaPixelId: "META123" });
    expect(trackPageView("/")).toBe(false);
    expect(trackViewContent({ content_name: "plans", currency: "BRL" })).toBe(false);
    expect(trackInitiateCheckout({ content_name: "pro", value: 297, currency: "BRL" })).toBe(false);
    expect(trackPurchase({ content_name: "pro", value: 297, currency: "BRL", eventID: "cs_1" })).toBe(false);
    expect(document.getElementById("navalhia-meta-pixel")).toBeNull();
  });

  it("com ID e aceite, PageView inicializa o pixel uma vez e não duplica a chamada imediata", () => {
    setTrackingConfigForTests({ metaPixelId: "META123" });
    setConsent("granted");
    expect(trackPageView("/")).toBe(true);
    trackPageView("/");
    expect(fbqCalls().filter((c) => c[0] === "init")).toHaveLength(1);
    expect(events("PageView")).toHaveLength(1);
  });

  it("ViewContent envia nome, categoria, valor e BRL", () => {
    setTrackingConfigForTests({ metaPixelId: "META123" });
    setConsent("granted");
    expect(
      trackViewContent({ content_name: "plans", content_category: "pricing", value: 297, currency: "BRL" }),
    ).toBe(true);
    expect(events("ViewContent")[0][2]).toMatchObject({
      content_name: "plans",
      content_category: "pricing",
      value: 297,
      currency: "BRL",
    });
  });

  it("InitiateCheckout resolve o plano por id, rótulo ou preço", () => {
    expect(planFromContentName("pro")).toBe("pro");
    expect(planFromContentName("Profissional")).toBe("pro");
    expect(planFromContentName("R$ 449")).toBe("premium");
    expect(planFromContentName("outro", 147)).toBe("essential");
    setTrackingConfigForTests({ metaPixelId: "META123" });
    setConsent("granted");
    trackInitiateCheckout({ content_name: "Profissional", value: 297, currency: "BRL" });
    expect(events("InitiateCheckout")[0][2]).toMatchObject({ content_name: "pro", value: 297, currency: "BRL" });
  });

  it("Purchase dispara uma vez por session_id, com eventID em hash (sem o session_id)", () => {
    setTrackingConfigForTests({ metaPixelId: "META123" });
    setConsent("granted");
    go("/onboarding?session_id=cs_test_reload");
    expect(trackPurchase({ content_name: "premium", value: 449, currency: "BRL", eventID: "cs_test_reload" })).toBe(true);
    expect(trackPurchase({ content_name: "premium", value: 449, currency: "BRL", eventID: "cs_test_reload" })).toBe(false);
    const purchases = events("Purchase");
    expect(purchases).toHaveLength(1);
    expect(purchases[0][2]).toMatchObject({ content_name: "premium", value: 449, currency: "BRL" });
    expect(JSON.stringify(purchases)).not.toContain("cs_test_reload");
  });

  it("eventos não saem fora das páginas de marketing", () => {
    setTrackingConfigForTests({ metaPixelId: "META123" });
    setConsent("granted");
    go("/app");
    expect(trackViewContent({ content_name: "plans" })).toBe(false);
    expect(events("ViewContent")).toHaveLength(0);
  });
});

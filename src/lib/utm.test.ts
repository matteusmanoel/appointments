import { beforeEach, describe, expect, it } from "vitest";
import { getStoredAttribution, resetTrackingForTests, setConsent } from "./tracking";
import {
  captureUtm,
  getFirstTouchUtm,
  getLastTouchUtm,
  getUtmForCheckout,
  readUtmFromSearch,
} from "./utm";

describe("utm: captura e persistência até o checkout", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    resetTrackingForTests();
    window.history.replaceState({}, "", "/");
  });

  it("lê só utm_*, fbclid e gclid da query", () => {
    expect(readUtmFromSearch("?utm_source=meta&utm_campaign=lanc&fbclid=fb.1&gclid=g.1&foo=bar")).toEqual({
      utm_source: "meta",
      utm_campaign: "lanc",
      fbclid: "fb.1",
      gclid: "g.1",
    });
  });

  it("sem consentimento, captura da URL mas não guarda nem envia ao checkout", () => {
    window.history.replaceState({}, "", "/?utm_source=meta&utm_medium=paid");
    expect(captureUtm()).toEqual({ utm_source: "meta", utm_medium: "paid" });
    expect(getLastTouchUtm()).toEqual({});
    expect(getUtmForCheckout()).toEqual({});
  });

  it("com aceite, persiste first/last touch e manda attribution + utm no checkout", () => {
    setConsent("granted");
    expect(captureUtm("?utm_source=instagram&utm_medium=organic&utm_content=reel1")).toEqual({ utm_source: "instagram", utm_medium: "organic", utm_content: "reel1" });
    expect(getStoredAttribution()).toBeTruthy();
    captureUtm("?utm_source=meta&utm_medium=paid&utm_campaign=t3&fbclid=fb.2");
    captureUtm("");
    expect(getFirstTouchUtm()).toMatchObject({ utm_source: "instagram", utm_content: "reel1" });
    expect(getLastTouchUtm()).toMatchObject({ utm_source: "meta", utm_campaign: "t3", fbclid: "fb.2" });
    const fields = getUtmForCheckout();
    expect(fields.marketing_consent).toBe(true);
    expect(fields.utm).toEqual(fields.attribution);
    expect(fields.utm).toMatchObject({ utm_source: "meta", first_utm_source: "instagram" });
  });

  it("com recusa, o checkout leva a recusa e nenhum utm", () => {
    setConsent("denied");
    captureUtm("?utm_source=meta");
    const fields = getUtmForCheckout();
    expect(fields.marketing_consent).toBe(false);
    expect(fields.utm).toBeUndefined();
    expect(fields.attribution).toBeUndefined();
  });
});

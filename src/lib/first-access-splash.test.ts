import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { INTRO_SEEN_KEY, markIntroSeen, shouldShowIntro } from "./first-access-splash";

function mockReducedMotion(reduce: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: reduce && query.includes("prefers-reduced-motion"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  }));
}

describe("first-access-splash", () => {
  beforeEach(() => {
    localStorage.clear();
    mockReducedMotion(false);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("mostra no primeiro acesso (sem flag, sem reduced-motion)", () => {
    expect(shouldShowIntro()).toBe(true);
  });

  it("não mostra depois de marcar como visto", () => {
    markIntroSeen();
    expect(localStorage.getItem(INTRO_SEEN_KEY)).toBe("1");
    expect(shouldShowIntro()).toBe(false);
  });

  it("não mostra quando prefers-reduced-motion está ativo", () => {
    mockReducedMotion(true);
    expect(shouldShowIntro()).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { MOBILE_TOAST_OFFSET } from "./sonner";

describe("Toaster (Sonner)", () => {
  it("no mobile fica acima da bottombar, com folga e safe-area", () => {
    expect(MOBILE_TOAST_OFFSET.bottom).toContain("var(--mobile-bottom-nav-h)");
    expect(MOBILE_TOAST_OFFSET.bottom).toContain("env(safe-area-inset-bottom)");
  });
});

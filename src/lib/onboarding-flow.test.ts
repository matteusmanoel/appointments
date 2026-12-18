import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ONBOARDING_DONE_KEY_PREFIX,
  buildWhatsAppOpenUrl,
  copyAndOpenWhatsApp,
  isOnboardingDone,
  markOnboardingDone,
  markOnboardingTrigger,
  normalizeBrazilWhatsApp,
  onboardingSteps,
  shouldShowOnboarding,
} from "./onboarding-flow";

describe("normalizeBrazilWhatsApp", () => {
  it.each([
    ["(45) 99999-9999", "5545999999999"],
    ["45999999999", "5545999999999"],
    ["+55 45 99999-9999", "5545999999999"],
    ["5545999999999", "5545999999999"],
    ["(45) 3333-4444", "554533334444"],
  ])("normaliza %s", (raw, out) => {
    expect(normalizeBrazilWhatsApp(raw)).toBe(out);
  });
  it.each(["", "123", "999999", "+1 415 555 0100 99", "abc"])("rejeita %s", (raw) => {
    expect(normalizeBrazilWhatsApp(raw)).toBeNull();
  });
});

describe("onboardingSteps", () => {
  it("essencial termina em hours", () => {
    expect(onboardingSteps({ pro: false })).toEqual(["whatsapp", "barbers", "services", "hours"]);
  });
  it("pro inclui connect", () => {
    expect(onboardingSteps({ pro: true })).toEqual(["whatsapp", "barbers", "services", "hours", "connect"]);
  });
});

describe("estado do onboarding", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  it("done por barbearia", () => {
    expect(isOnboardingDone("b1")).toBe(false);
    markOnboardingDone("b1");
    expect(localStorage.getItem(ONBOARDING_DONE_KEY_PREFIX + "b1")).toBe("1");
    expect(isOnboardingDone("b1")).toBe(true);
    expect(isOnboardingDone("b2")).toBe(false);
  });
  it("gatilho só mostra se não concluído", () => {
    expect(shouldShowOnboarding("b1")).toBe(false);
    markOnboardingTrigger();
    expect(shouldShowOnboarding("b1")).toBe(true);
    markOnboardingDone("b1");
    expect(shouldShowOnboarding("b1")).toBe(false);
  });
});

describe("copyAndOpenWhatsApp", () => {
  it("link sem número", () => {
    expect(buildWhatsAppOpenUrl()).toEqual({ primary: "whatsapp://", fallback: "https://wa.me/" });
  });

  function setup(over: Record<string, unknown> = {}) {
    let scheduled: (() => void) | null = null;
    const deps = {
      writeClipboard: vi.fn().mockResolvedValue(undefined),
      legacyCopy: vi.fn().mockReturnValue(true),
      navigate: vi.fn(),
      open: vi.fn(),
      setTimeout: vi.fn((fn: () => void) => {
        scheduled = fn;
        return 1;
      }),
      isVisible: vi.fn().mockReturnValue(true),
      ...over,
    };
    return { deps, fire: () => scheduled?.() };
  }

  it("copia, abre deep link e abre fallback se a página continua visível", async () => {
    const { deps, fire } = setup();
    const r = await copyAndOpenWhatsApp("ABCD-1234", deps);
    expect(r.copied).toBe(true);
    expect(deps.writeClipboard).toHaveBeenCalledWith("ABCD-1234");
    expect(deps.navigate).toHaveBeenCalledWith("whatsapp://");
    expect(deps.setTimeout).toHaveBeenCalledWith(expect.any(Function), 1200);
    fire();
    expect(deps.open).toHaveBeenCalledWith("https://wa.me/", "_blank", "noopener");
  });

  it("não abre fallback se a página ficou oculta", async () => {
    const { deps, fire } = setup({ isVisible: vi.fn().mockReturnValue(false) });
    await copyAndOpenWhatsApp("1234", deps);
    fire();
    expect(deps.open).not.toHaveBeenCalled();
  });

  it("usa cópia legada quando o clipboard falha", async () => {
    const { deps } = setup({ writeClipboard: vi.fn().mockRejectedValue(new Error("denied")) });
    const r = await copyAndOpenWhatsApp("1234", deps);
    expect(deps.legacyCopy).toHaveBeenCalledWith("1234");
    expect(r.copied).toBe(true);
    expect(deps.navigate).toHaveBeenCalled();
  });

  it("copied=false se tudo falha, mas ainda abre o WhatsApp", async () => {
    const { deps } = setup({
      writeClipboard: vi.fn().mockRejectedValue(new Error("x")),
      legacyCopy: vi.fn().mockReturnValue(false),
    });
    const r = await copyAndOpenWhatsApp("1234", deps);
    expect(r.copied).toBe(false);
    expect(deps.navigate).toHaveBeenCalledWith("whatsapp://");
  });
});

import { afterEach, describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useVisualViewport } from "./use-visual-viewport";

type Listener = () => void;

function mockVisualViewport(height: number, offsetTop = 0) {
  const listeners: Record<string, Listener[]> = {};
  const vv = {
    height,
    offsetTop,
    addEventListener: (t: string, l: Listener) => (listeners[t] ??= []).push(l),
    removeEventListener: (t: string, l: Listener) => {
      listeners[t] = (listeners[t] ?? []).filter((x) => x !== l);
    },
  };
  Object.defineProperty(window, "visualViewport", { configurable: true, value: vv });
  return {
    vv,
    fire: (t: string) => (listeners[t] ?? []).forEach((l) => l()),
  };
}

describe("useVisualViewport", () => {
  afterEach(() => {
    Object.defineProperty(window, "visualViewport", { configurable: true, value: undefined });
  });

  it("sem suporte retorna height null (CSS cai em 100dvh)", () => {
    Object.defineProperty(window, "visualViewport", { configurable: true, value: undefined });
    const { result } = renderHook(() => useVisualViewport());
    expect(result.current.height).toBeNull();
    expect(result.current.keyboardOpen).toBe(false);
  });

  it("calcula keyboardInset quando o teclado abre", async () => {
    const inner = window.innerHeight;
    const m = mockVisualViewport(inner);
    const { result } = renderHook(() => useVisualViewport());
    expect(result.current.keyboardInset).toBe(0);
    m.vv.height = inner - 300;
    await act(async () => {
      m.fire("resize");
      await new Promise((r) => requestAnimationFrame(() => r(null)));
    });
    expect(result.current.height).toBe(inner - 300);
    expect(result.current.keyboardInset).toBe(300);
    expect(result.current.keyboardOpen).toBe(true);
  });
});

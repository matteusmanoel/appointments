import { useEffect, useState } from "react";

export type VisualViewportState = {
  /** Altura visível (px) descontando o teclado virtual. `null` sem suporte/SSR. */
  height: number | null;
  /** Deslocamento do viewport visual em relação ao layout (iOS rola a página ao focar). */
  offsetTop: number;
  /** Altura ocupada pelo teclado virtual (px). 0 quando fechado. */
  keyboardInset: number;
  /** Heurística: teclado aberto quando ocupa mais que 120px. */
  keyboardOpen: boolean;
};

const KEYBOARD_THRESHOLD_PX = 120;

function read(): VisualViewportState {
  if (typeof window === "undefined" || !window.visualViewport) {
    return { height: null, offsetTop: 0, keyboardInset: 0, keyboardOpen: false };
  }
  const vv = window.visualViewport;
  const layoutHeight = window.innerHeight;
  const inset = Math.max(0, Math.round(layoutHeight - vv.height - vv.offsetTop));
  return {
    height: Math.round(vv.height),
    offsetTop: Math.round(vv.offsetTop),
    keyboardInset: inset,
    keyboardOpen: inset > KEYBOARD_THRESHOLD_PX,
  };
}

/**
 * Mede o viewport visual em tempo real (teclado virtual no iOS Safari/Chrome Android).
 * Sem suporte a `visualViewport`, retorna `height: null` e o CSS deve cair em `100dvh`.
 */
export function useVisualViewport(enabled = true): VisualViewportState {
  const [state, setState] = useState<VisualViewportState>(() =>
    enabled ? read() : { height: null, offsetTop: 0, keyboardInset: 0, keyboardOpen: false },
  );

  useEffect(() => {
    if (!enabled || typeof window === "undefined" || !window.visualViewport) return;
    const vv = window.visualViewport;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        setState((prev) => {
          const next = read();
          return prev.height === next.height &&
            prev.offsetTop === next.offsetTop &&
            prev.keyboardInset === next.keyboardInset
            ? prev
            : next;
        });
      });
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    window.addEventListener("orientationchange", update);
    return () => {
      cancelAnimationFrame(frame);
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
      window.removeEventListener("orientationchange", update);
    };
  }, [enabled]);

  return state;
}

function isTextEntry(el: Element | null): el is HTMLElement {
  if (!el || !(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
  if (el instanceof HTMLInputElement) {
    return !["button", "submit", "reset", "checkbox", "radio", "range", "file", "color", "hidden"].includes(el.type);
  }
  return false;
}

/**
 * Ao focar um campo dentro de `container`, rola suavemente até ele depois que o teclado
 * termina de abrir (o resize do viewport chega ~250ms depois do focus no iOS).
 */
export function scrollFocusedIntoView(target: EventTarget | null, delayMs = 280): void {
  if (typeof window === "undefined") return;
  const el = target as Element | null;
  if (!isTextEntry(el)) return;
  window.setTimeout(() => {
    if (document.activeElement !== el || typeof el.scrollIntoView !== "function") return;
    el.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, delayMs);
}

/** Handler pronto para `onFocusCapture` de containers com formulários. */
export function handleFocusScroll(e: { target: EventTarget | null }): void {
  scrollFocusedIntoView(e.target);
}

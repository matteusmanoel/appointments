import { useCallback, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from "react";

const SNAP_EASING = "cubic-bezier(0.32, 0.72, 0, 1)";

type Options = {
  enabled: boolean;
  contentRef: RefObject<HTMLElement>;
  /** Fecha o sheet. Padrão: dispara Escape (o Radix fecha só a camada do topo e respeita `onEscapeKeyDown`). */
  onDismiss?: () => void;
  /** Distância (px) que, ao soltar, fecha. */
  distanceThreshold?: number;
  /** Velocidade (px/ms) para baixo que fecha mesmo com pouca distância. */
  velocityThreshold?: number;
};

function dismissTopLayer() {
  if (typeof document === "undefined") return;
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
}

/**
 * Arrastar o puxador de um bottom-sheet para baixo para fechar (só toque/caneta).
 * Acompanha o dedo com translateY e decide por distância ou velocidade ao soltar.
 */
export function useSheetDragToDismiss({
  enabled,
  contentRef,
  onDismiss = dismissTopLayer,
  distanceThreshold = 110,
  velocityThreshold = 0.5,
}: Options) {
  const g = useRef({ active: false, pointerId: -1, startY: 0, lastY: 0, lastT: 0, offset: 0, velocity: 0 });

  const apply = useCallback(
    (offset: number, animate: boolean) => {
      const el = contentRef.current;
      if (!el) return;
      el.style.transition = animate ? `transform 260ms ${SNAP_EASING}` : "none";
      el.style.transform = offset ? `translate3d(0,${offset}px,0)` : "";
    },
    [contentRef],
  );

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (!enabled || e.pointerType === "mouse" || !e.isPrimary) return;
      const s = g.current;
      s.active = true;
      s.pointerId = e.pointerId;
      s.startY = s.lastY = e.clientY;
      s.lastT = e.timeStamp;
      s.offset = 0;
      s.velocity = 0;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* sem suporte: segue sem captura */
      }
    },
    [enabled],
  );

  const onPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      const s = g.current;
      if (!s.active || e.pointerId !== s.pointerId) return;
      const dy = e.clientY - s.startY;
      s.offset = dy > 0 ? dy : dy * 0.1;
      const dt = Math.max(1, e.timeStamp - s.lastT);
      s.velocity = (e.clientY - s.lastY) / dt;
      s.lastY = e.clientY;
      s.lastT = e.timeStamp;
      apply(s.offset, false);
    },
    [apply],
  );

  const end = useCallback(
    (e: ReactPointerEvent<HTMLElement>, cancelled: boolean) => {
      const s = g.current;
      if (!s.active || e.pointerId !== s.pointerId) return;
      s.active = false;
      const shouldClose =
        !cancelled && (s.offset > distanceThreshold || (s.offset > 24 && s.velocity > velocityThreshold));
      if (shouldClose) {
        apply(0, false);
        onDismiss();
      } else {
        apply(0, true);
      }
    },
    [apply, distanceThreshold, onDismiss, velocityThreshold],
  );

  return {
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: useCallback((e: ReactPointerEvent<HTMLElement>) => end(e, false), [end]),
      onPointerCancel: useCallback((e: ReactPointerEvent<HTMLElement>) => end(e, true), [end]),
    },
  };
}

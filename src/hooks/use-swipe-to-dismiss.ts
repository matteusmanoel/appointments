import { useCallback, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from "react";

export type SwipeDirection = "left" | "right";

type Options = {
  enabled: boolean;
  /** Sentido do gesto que fecha (sidebar à esquerda fecha arrastando para a esquerda). */
  direction: SwipeDirection;
  contentRef: RefObject<HTMLElement>;
  overlayRef?: RefObject<HTMLElement>;
  onDismiss: () => void;
  /** Fração da largura que, ao soltar, fecha. */
  distanceThreshold?: number;
  /** Velocidade (px/ms) no sentido de fechar que fecha mesmo com pouca distância. */
  velocityThreshold?: number;
};

const AXIS_LOCK_PX = 8;
const SNAP_EASING = "cubic-bezier(0.32, 0.72, 0, 1)";

/**
 * Gesto nativo de arrastar para fechar um painel lateral: acompanha o dedo com translateX,
 * esmaece o backdrop proporcionalmente e decide por distância ou velocidade ao soltar.
 * Só reage a toque/caneta e só trava no eixo X quando o movimento é mais horizontal que
 * vertical, para não brigar com o scroll (use `touch-action: pan-y` no painel).
 */
export function useSwipeToDismiss({
  enabled,
  direction,
  contentRef,
  overlayRef,
  onDismiss,
  distanceThreshold = 0.35,
  velocityThreshold = 0.45,
}: Options) {
  const g = useRef({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    axis: null as null | "x" | "y",
    offset: 0,
    lastX: 0,
    lastT: 0,
    velocity: 0,
    suppressClick: false,
  });

  const sign = direction === "left" ? -1 : 1;

  const apply = useCallback(
    (offset: number, animate: boolean) => {
      const el = contentRef.current;
      if (!el) return;
      const width = el.offsetWidth || 1;
      el.style.transition = animate ? `transform 260ms ${SNAP_EASING}` : "none";
      el.style.transform = offset ? `translate3d(${offset}px,0,0)` : "";
      const overlay = overlayRef?.current;
      if (overlay) {
        overlay.style.transition = animate ? `opacity 260ms ${SNAP_EASING}` : "none";
        overlay.style.opacity = offset ? String(Math.max(0, 1 - Math.abs(offset) / width)) : "";
      }
    },
    [contentRef, overlayRef],
  );

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (!enabled || e.pointerType === "mouse" || !e.isPrimary) return;
      const s = g.current;
      s.active = true;
      s.pointerId = e.pointerId;
      s.startX = s.lastX = e.clientX;
      s.startY = e.clientY;
      s.lastT = e.timeStamp;
      s.axis = null;
      s.offset = 0;
      s.velocity = 0;
      s.suppressClick = false;
    },
    [enabled],
  );

  const onPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      const s = g.current;
      if (!s.active || e.pointerId !== s.pointerId) return;
      const dx = e.clientX - s.startX;
      const dy = e.clientY - s.startY;
      if (s.axis === null) {
        if (Math.abs(dx) < AXIS_LOCK_PX && Math.abs(dy) < AXIS_LOCK_PX) return;
        s.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
        if (s.axis === "y") {
          s.active = false;
          return;
        }
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* sem suporte: segue sem captura */
        }
      }
      // Só desloca no sentido de fechar; no sentido oposto, resistência forte.
      const towardsClose = dx * sign > 0;
      s.offset = towardsClose ? dx : dx * 0.08;
      const dt = Math.max(1, e.timeStamp - s.lastT);
      s.velocity = ((e.clientX - s.lastX) / dt) * sign;
      s.lastX = e.clientX;
      s.lastT = e.timeStamp;
      s.suppressClick = true;
      apply(s.offset, false);
    },
    [apply, sign],
  );

  const end = useCallback(
    (e: ReactPointerEvent<HTMLElement>, cancelled: boolean) => {
      const s = g.current;
      if (!s.active || e.pointerId !== s.pointerId) return;
      s.active = false;
      if (s.axis !== "x") return;
      const el = contentRef.current;
      const width = el?.offsetWidth || 1;
      const distance = s.offset * sign;
      const shouldClose =
        !cancelled && (distance > width * distanceThreshold || (distance > 24 && s.velocity > velocityThreshold));
      if (shouldClose) {
        // A animação de saída do Radix parte da posição atual (inline transform).
        if (el) el.style.transition = "none";
        onDismiss();
      } else {
        apply(0, true);
      }
    },
    [apply, contentRef, distanceThreshold, onDismiss, sign, velocityThreshold],
  );

  const onPointerUp = useCallback((e: ReactPointerEvent<HTMLElement>) => end(e, false), [end]);
  const onPointerCancel = useCallback((e: ReactPointerEvent<HTMLElement>) => end(e, true), [end]);

  /** Evita que o fim de um arrasto dispare clique em link/botão sob o dedo. */
  const onClickCapture = useCallback((e: { preventDefault: () => void; stopPropagation: () => void }) => {
    if (g.current.suppressClick) {
      g.current.suppressClick = false;
      e.preventDefault();
      e.stopPropagation();
    }
  }, []);

  return { onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onClickCapture };
}

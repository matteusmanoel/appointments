import { useCallback, useEffect, useRef, useState } from "react";
import {
  INTRO_SEEN_KEY,
  markIntroSeen,
  prefersReducedMotion,
  shouldShowIntro,
} from "@/lib/first-access-splash";

type LoadingIntroProps = {
  /**
   * Modo controlado (replay): quando definido, ignora a regra de primeiro acesso e
   * exibe o vídeo enquanto `open` for true. Sem a prop, roda só no primeiro acesso.
   */
  open?: boolean;
  /** Chamado ao terminar o vídeo, ao clicar em "Pular" ou no timeout de segurança. */
  onDone?: () => void;
};

/**
 * Splash de marca: vídeo leve (dark + violeta/dourado), vertical,
 * autoPlay muted playsInline. Botão "Pular", dismiss automático ao terminar e
 * fallback gracioso (gradiente CSS + logo) se o vídeo falhar ou em prefers-reduced-motion.
 */
export function LoadingIntro({ open, onDone }: LoadingIntroProps = {}) {
  const controlled = open !== undefined;
  const [show, setShow] = useState<boolean>(() => (controlled ? !!open : shouldShowIntro()));
  const [leaving, setLeaving] = useState(false);
  const [videoFailed, setVideoFailed] = useState(() => controlled && prefersReducedMotion());
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const dismissedRef = useRef(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  // Replay: reabre sempre que o pai liga `open`.
  useEffect(() => {
    if (!controlled) return;
    if (open) {
      dismissedRef.current = false;
      setLeaving(false);
      setShow(true);
    } else {
      setShow(false);
    }
  }, [controlled, open]);

  const dismiss = useCallback(() => {
    if (dismissedRef.current) return;
    dismissedRef.current = true;
    if (!controlled) markIntroSeen();
    setLeaving(true);
    // Deixa a transição de opacidade terminar antes de desmontar.
    window.setTimeout(() => {
      setShow(false);
      onDoneRef.current?.();
    }, 420);
  }, [controlled]);

  // Segurança: nunca prender o usuário no splash (vídeo travado, autoplay negado etc.).
  useEffect(() => {
    if (!show) return;
    const maxMs = videoFailed ? 1600 : 6000;
    const t = window.setTimeout(dismiss, maxMs);
    return () => window.clearTimeout(t);
  }, [show, videoFailed, dismiss]);

  // Tenta iniciar a reprodução; se o navegador bloquear, cai no fallback.
  useEffect(() => {
    if (!show || videoFailed) return;
    const v = videoRef.current;
    if (!v) return;
    const p = v.play();
    if (p && typeof p.catch === "function") {
      p.catch(() => setVideoFailed(true));
    }
  }, [show, videoFailed]);

  if (!show) return null;

  return (
    <div
      role="dialog"
      aria-label="Abertura NavalhIA"
      aria-live="polite"
      data-testid="loading-intro"
      className={`fixed inset-0 z-[9999] flex items-center justify-center bg-[#070709] transition-opacity duration-400 ${
        leaving ? "opacity-0" : "opacity-100"
      }`}
    >
      {videoFailed ? (
        <div className="relative flex h-full w-full items-center justify-center overflow-hidden">
          {/* Fallback CSS: brilho violeta radial + logo, sem depender de vídeo/motion */}
          <div
            aria-hidden
            className="absolute inset-0"
            style={{
              background:
                "radial-gradient(60% 40% at 50% 45%, rgba(109,40,217,0.45), rgba(7,7,9,0) 70%), #070709",
            }}
          />
          <div className="relative flex flex-col items-center gap-5 px-8">
            <img
              src="/navalhia-logo-header.png"
              alt="NavalhIA"
              className="w-56 max-w-[70vw] animate-in fade-in duration-700"
            />
            <div className="h-0.5 w-40 rounded-full bg-gradient-to-r from-transparent via-[#D4AF37] to-transparent" />
          </div>
        </div>
      ) : (
        <video
          ref={videoRef}
          className="h-full w-full object-contain"
          poster="/loading-intro-poster.jpg"
          autoPlay
          muted
          playsInline
          preload="auto"
          onEnded={dismiss}
          onError={() => setVideoFailed(true)}
        >
          <source src="/loading-intro.webm" type="video/webm" />
          <source src="/loading-intro.mp4" type="video/mp4" />
        </video>
      )}

      <button
        type="button"
        onClick={dismiss}
        className="absolute right-4 top-4 min-h-11 rounded-full border border-white/20 bg-black/40 px-4 py-1.5 text-sm font-medium text-white/80 backdrop-blur-sm transition-colors hover:bg-black/60 hover:text-white"
        style={{ top: "max(1rem, env(safe-area-inset-top))" }}
      >
        Pular
      </button>
    </div>
  );
}

export { INTRO_SEEN_KEY };

import { useEffect, useState } from "react";
import { Plus, Share, Smartphone, X } from "lucide-react";
import { Button } from "@/components/ui/button";

const DISMISS_KEY = "navalhia_pwa_install_dismissed";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return window.matchMedia("(display-mode: standalone)").matches || nav.standalone === true;
}

function isIosSafari(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/i.test(ua);
  const webkit = /WebKit/i.test(ua);
  const other = /CriOS|FxiOS|EdgiOS/i.test(ua);
  return ios && webkit && !other;
}

function isMobileClient(): boolean {
  if (typeof navigator === "undefined") return false;
  if (/iPhone|iPad|iPod|Android/i.test(navigator.userAgent)) return true;
  return typeof window.matchMedia === "function" && window.matchMedia("(max-width: 768px)").matches;
}

type Variant = "ios" | "android";

/**
 * Convite compacto (uma linha) para instalar o NavalhIA na tela de início.
 * Exibido só no Dashboard para não empurrar CTAs de outras telas.
 * Some em modo standalone, depois de dispensar (persistido em localStorage) ou em desktop sem o evento do Chrome.
 */
export function InstallPrompt({ force = false, variant }: { force?: boolean; variant?: Variant }) {
  const [dismissed, setDismissed] = useState(() => {
    try {
      return typeof window !== "undefined" && localStorage.getItem(DISMISS_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [standalone, setStandalone] = useState(false);
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setStandalone(isStandalone());
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setDeferred(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setInstalled(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const ios = variant === "ios" || (variant !== "android" && isIosSafari());
  const showAndroid = variant === "android" || !!deferred;
  const eligible = ios || showAndroid || isMobileClient();
  if (installed || dismissed) return null;
  if (!force && (standalone || !eligible)) return null;

  const dismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      /* ignore */
    }
  };

  const install = async () => {
    if (!deferred) return;
    await deferred.prompt();
    const choice = await deferred.userChoice;
    setDeferred(null);
    if (choice.outcome === "accepted") setInstalled(true);
  };

  return (
    <div
      role="region"
      aria-label="Instalar o app"
      data-testid="pwa-install-prompt"
      className="mb-3 flex items-center gap-3 rounded-xl border border-border bg-card px-3 py-2 shadow-sm"
    >
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Smartphone className="h-4 w-4" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold leading-tight text-foreground">Adicionar à tela de início</p>
        {ios ? (
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1 text-xs leading-snug text-muted-foreground">
            <Share className="h-3 w-3 shrink-0 text-primary" aria-hidden />
            <span>Compartilhar</span>
            <span aria-hidden>›</span>
            <Plus className="h-3 w-3 shrink-0 text-primary" aria-hidden />
            <span>Adicionar à Tela de Início</span>
          </p>
        ) : (
          <p className="mt-0.5 text-xs leading-snug text-muted-foreground">Abra o NavalhIA como um app.</p>
        )}
      </div>
      {!ios && (showAndroid || force) && (
        <Button
          type="button"
          size="sm"
          className="h-8 shrink-0 px-3"
          onClick={() => void install()}
          disabled={!deferred && variant !== "android"}
          aria-label="Adicionar à tela de início"
        >
          Instalar
        </Button>
      )}
      <button
        type="button"
        aria-label="Agora não"
        onClick={dismiss}
        className="-mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
      >
        <X className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
}

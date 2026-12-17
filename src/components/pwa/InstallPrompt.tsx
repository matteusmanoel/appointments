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
 * Convite para instalar o NavalhIA na tela de início.
 * Some em modo standalone, depois de dispensar, ou em desktop sem o evento do Chrome.
 */
export function InstallPrompt({ force = false, variant }: { force?: boolean; variant?: Variant }) {
  const [dismissed, setDismissed] = useState(false);
  const [standalone, setStandalone] = useState(false);
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      if (localStorage.getItem(DISMISS_KEY) === "1") setDismissed(true);
    } catch {
      /* ignore */
    }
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
      className="mb-4 rounded-xl border border-border bg-card p-4 shadow-sm"
    >
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Smartphone className="h-4 w-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-foreground">Adicionar à tela de início</p>
          <p className="mt-0.5 text-sm text-muted-foreground">Abra o NavalhIA como um app.</p>
        </div>
        <button type="button" aria-label="Fechar" onClick={dismiss} className="rounded-md p-1 text-muted-foreground hover:text-foreground">
          <X className="h-4 w-4" />
        </button>
      </div>

      {ios ? (
        <ol className="mt-3 space-y-2 text-sm text-foreground">
          <li className="flex items-center gap-2">
            <Share className="h-4 w-4 shrink-0 text-primary" aria-hidden />
            <span>1. Toque em Compartilhar</span>
          </li>
          <li className="flex items-center gap-2">
            <Plus className="h-4 w-4 shrink-0 text-primary" aria-hidden />
            <span>2. Toque em Adicionar à Tela de Início</span>
          </li>
        </ol>
      ) : showAndroid || force ? (
        <Button type="button" className="mt-3 w-full" onClick={() => void install()} disabled={!deferred && variant !== "android"}>
          Adicionar à tela de início
        </Button>
      ) : null}

      <button type="button" onClick={dismiss} className="mt-3 text-xs text-muted-foreground underline-offset-2 hover:underline">
        Agora não
      </button>
    </div>
  );
}

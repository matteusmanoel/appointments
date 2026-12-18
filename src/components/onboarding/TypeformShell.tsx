import type { CSSProperties, ReactNode } from "react";
import { ArrowLeft, Bot, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { handleFocusScroll, useVisualViewport } from "@/hooks/use-visual-viewport";

type TypeformShellProps = {
  /** 0..1 */
  progress: number;
  stepKey: string;
  title: string;
  hint?: string;
  children: ReactNode;
  primaryLabel: string;
  onPrimary: () => void;
  primaryDisabled?: boolean;
  primaryLoading?: boolean;
  onBack?: () => void;
  onAi?: () => void;
  secondary?: { label: string; onClick: () => void };
  /** Esconde o rodapé padrão (ex.: tela de introdução com botões próprios). */
  hideFooter?: boolean;
  /** Mostra um X no topo para sair do fluxo (ex.: etapa de conexão do WhatsApp). */
  onClose?: { label: string; onClick: () => void };
};

export function TypeformShell({
  progress,
  stepKey,
  title,
  hint,
  children,
  primaryLabel,
  onPrimary,
  primaryDisabled,
  primaryLoading,
  onBack,
  onAi,
  secondary,
  hideFooter,
  onClose,
}: TypeformShellProps) {
  const pct = Math.max(0, Math.min(1, progress)) * 100;
  const vv = useVisualViewport();
  // Ocupa exatamente a área visível (acima do teclado). Sem visualViewport: 100dvh.
  const rootStyle: CSSProperties | undefined =
    vv.height != null
      ? { height: `${vv.height}px`, transform: vv.offsetTop ? `translateY(${vv.offsetTop}px)` : undefined }
      : undefined;
  return (
    <div
      className="flex h-[100dvh] min-h-0 w-full flex-col overflow-hidden overscroll-none bg-background text-foreground"
      style={rootStyle}
      data-keyboard-open={vv.keyboardOpen ? "true" : undefined}
    >
      <div
        className="h-1 w-full shrink-0 bg-muted"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
        aria-label="Progresso do onboarding"
      >
        <div
          className="h-full bg-primary transition-[width] duration-500 ease-out motion-reduce:transition-none"
          style={{ width: `${pct}%` }}
        />
      </div>
      <header className="flex shrink-0 items-center justify-between px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <img src="/logo-v5.png" alt="NavalhIA" className="h-7 w-7 object-contain" />
        <div className="flex items-center gap-1">
          {onAi && (
            <Button type="button" variant="ghost" size="sm" onClick={onAi} className="min-h-10 gap-1.5 text-muted-foreground">
              <Bot className="h-4 w-4" />
              Falar com uma IA
            </Button>
          )}
          {onClose && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onClose.onClick}
              aria-label={onClose.label}
              className="min-h-10 min-w-10 text-muted-foreground"
            >
              <X className="h-5 w-5" aria-hidden />
            </Button>
          )}
        </div>
      </header>
      <main
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6 [-webkit-overflow-scrolling:touch]"
        onFocusCapture={handleFocusScroll}
      >
        <div
          key={stepKey}
          className="mx-auto flex w-full max-w-lg flex-col gap-5 pt-4 animate-in fade-in slide-in-from-right-4 duration-300 motion-reduce:animate-none"
        >
          <div className="space-y-1">
            <h1 className="font-display text-2xl font-semibold leading-tight">{title}</h1>
            {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
          </div>
          {children}
        </div>
      </main>
      {!hideFooter && (
        <footer
          className={cn(
            "shrink-0 border-t border-border bg-background px-5 pt-3",
            // Com teclado aberto a safe-area inferior fica atrás do teclado: não soma.
            vv.keyboardOpen ? "pb-3" : "pb-[calc(0.75rem+env(safe-area-inset-bottom))]",
          )}
        >
          <div className="mx-auto flex w-full max-w-lg flex-col gap-2">
            <div className="flex items-center gap-2">
              {onBack && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={onBack}
                  aria-label="Voltar"
                  className="min-h-12 min-w-12 shrink-0 text-muted-foreground"
                >
                  <ArrowLeft className="h-5 w-5" />
                </Button>
              )}
              <Button
                type="button"
                // Mantém o foco no input: o teclado não fecha/pula ao tocar em Continuar.
                onMouseDown={(e) => e.preventDefault()}
                onClick={onPrimary}
                disabled={primaryDisabled || primaryLoading}
                className="min-h-12 flex-1 text-base"
              >
                {primaryLoading ? "Salvando..." : primaryLabel}
              </Button>
            </div>
            {secondary && (
              <button
                type="button"
                onClick={secondary.onClick}
                className="min-h-10 text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground"
              >
                {secondary.label}
              </button>
            )}
          </div>
        </footer>
      )}
    </div>
  );
}

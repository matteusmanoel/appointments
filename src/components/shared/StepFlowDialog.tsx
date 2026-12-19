import { type CSSProperties, type KeyboardEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, Loader2, X } from "lucide-react";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useVisualViewport } from "@/hooks/use-visual-viewport";
import { cn } from "@/lib/utils";

/** Resultado da validação de uma etapa: mensagem de erro, ou vazio quando está tudo certo. */
export type StepValidationResult = string | null | undefined | void;

export type StepFlowStep = {
  /** Identificador estável da etapa (usado em chave de animação e testes). */
  id: string;
  /** Pergunta principal (título grande). */
  question: string;
  /** Subtítulo curto de incentivo. */
  incentive?: string;
  /** Conteúdo da etapa (campos, cards, resumo). */
  content: ReactNode;
  /** Valida antes de avançar. Retorne a mensagem de erro para bloquear o avanço. */
  validate?: () => StepValidationResult | Promise<StepValidationResult>;
  /** Etapa opcional: mostra o botão "Pular". */
  optional?: boolean;
  /** Chamado ao pular (ex.: limpar campos opcionais). */
  onSkip?: () => void;
  /** Quando true, a etapa é pulada automaticamente (ex.: Filial com uma única unidade). */
  skip?: boolean;
  /** Texto do botão principal nesta etapa (padrão: "Continuar"; na última, `submitLabel`). */
  nextLabel?: string;
};

export interface StepFlowDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Nome do fluxo (acessível; ex.: "Novo cliente"). */
  title: string;
  steps: StepFlowStep[];
  /** Chamado ao confirmar a última etapa (após a validação dela). */
  onSubmit: () => void | Promise<void>;
  /** Texto do botão final (ex.: "Cadastrar cliente"). */
  submitLabel: string;
  /** Estado de envio (desabilita botões e mostra loading). */
  submitting?: boolean;
  /** Avisado sempre que a etapa visível muda. */
  onStepChange?: (stepId: string) => void;
  /** Etapa inicial ao abrir (id). Padrão: a primeira visível. */
  initialStepId?: string;
}

function isSimpleTextInput(el: EventTarget | null): el is HTMLInputElement {
  if (!(el instanceof HTMLInputElement)) return false;
  return !["button", "submit", "reset", "checkbox", "radio", "range", "file", "color", "hidden"].includes(el.type);
}

const SMALL_SCREEN_QUERY = 640;

/**
 * Fluxo de cadastro passo a passo (estilo Typeform).
 * - Mobile: tela cheia acompanhando o viewport visual (teclado iOS aberto não cobre o rodapé).
 * - Desktop: modal focado.
 * - Header fixo (voltar, progresso, fechar), corpo rolável e rodapé fixo com CTA full-width.
 */
export function StepFlowDialog({
  open,
  onOpenChange,
  title,
  steps,
  onSubmit,
  submitLabel,
  submitting = false,
  onStepChange,
  initialStepId,
}: StepFlowDialogProps) {
  const visibleSteps = useMemo(() => steps.filter((s) => !s.skip), [steps]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [direction, setDirection] = useState<"forward" | "back">("forward");
  const [validating, setValidating] = useState(false);
  const busyRef = useRef(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  // Ao abrir: volta para a primeira etapa (ou a inicial pedida).
  useEffect(() => {
    if (!open) return;
    const first = (initialStepId && visibleSteps.find((s) => s.id === initialStepId)?.id) || visibleSteps[0]?.id || null;
    setCurrentId(first);
    setError(null);
    setDirection("forward");
    busyRef.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Se a etapa atual deixar de ser visível (ex.: lista de filiais mudou), cai na mais próxima válida.
  const index = Math.max(
    0,
    visibleSteps.findIndex((s) => s.id === currentId),
  );
  const step = visibleSteps[index];
  const total = visibleSteps.length;
  const isFirst = index === 0;
  const isLast = index === total - 1;

  useEffect(() => {
    if (open && step) onStepChange?.(step.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, step?.id]);

  // Rola o corpo para o topo ao trocar de etapa.
  useEffect(() => {
    bodyRef.current?.scrollTo?.({ top: 0 });
  }, [step?.id]);

  const goTo = useCallback(
    (nextIndex: number, dir: "forward" | "back") => {
      const target = visibleSteps[nextIndex];
      if (!target) return;
      setDirection(dir);
      setError(null);
      setCurrentId(target.id);
    },
    [visibleSteps],
  );

  const handleBack = useCallback(() => {
    if (isFirst || submitting) return;
    goTo(index - 1, "back");
  }, [goTo, index, isFirst, submitting]);

  const handleNext = useCallback(async () => {
    if (!step || busyRef.current || submitting) return;
    busyRef.current = true;
    setValidating(true);
    try {
      const result = step.validate ? await step.validate() : null;
      if (typeof result === "string" && result.length > 0) {
        setError(result);
        return;
      }
      setError(null);
      if (isLast) {
        await onSubmit();
      } else {
        goTo(index + 1, "forward");
      }
    } finally {
      busyRef.current = false;
      setValidating(false);
    }
  }, [goTo, index, isLast, onSubmit, step, submitting]);

  const handleSkip = useCallback(() => {
    if (!step || isLast || submitting) return;
    step.onSkip?.();
    goTo(index + 1, "forward");
  }, [goTo, index, isLast, step, submitting]);

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    // Só inputs de texto simples: textarea (quebra de linha), selects e botões mantêm o comportamento padrão.
    if (!isSimpleTextInput(e.target)) return;
    e.preventDefault();
    void handleNext();
  };

  // Tela cheia no mobile acompanhando o viewport visual (teclado virtual iOS).
  const vv = useVisualViewport(open);
  const smallScreen = typeof window !== "undefined" && window.innerWidth < SMALL_SCREEN_QUERY;
  const contentStyle: CSSProperties | undefined =
    smallScreen && vv.height != null
      ? { top: `${vv.offsetTop}px`, height: `${vv.height}px`, maxHeight: `${vv.height}px` }
      : undefined;

  const pct = total > 0 ? ((index + 1) / total) * 100 : 0;
  const busy = submitting || validating;
  const primaryLabel = isLast ? submitLabel : step?.nextLabel ?? "Continuar";

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (submitting && !o) return;
        onOpenChange(o);
      }}
    >
      <DialogContent
        hideClose
        keyboardMode="none"
        style={contentStyle}
        data-testid="step-flow-dialog"
        className={cn(
          "left-0 top-0 h-[100dvh] max-h-[100dvh] w-screen max-w-none translate-x-0 translate-y-0 gap-0 overflow-hidden rounded-none border-0 p-0 sm:p-0",
          "data-[state=closed]:slide-out-to-left-0 data-[state=closed]:slide-out-to-top-0 data-[state=open]:slide-in-from-left-0 data-[state=open]:slide-in-from-top-0",
          "sm:left-1/2 sm:top-1/2 sm:h-auto sm:max-h-[88dvh] sm:w-full sm:max-w-lg sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:border",
        )}
        onKeyDown={handleKeyDown}
        onInteractOutside={(e) => {
          if (submitting) e.preventDefault();
        }}
      >
        {/* Barra de progresso fina no topo */}
        <div
          className="h-1 w-full shrink-0 bg-muted"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(pct)}
          aria-label={`Progresso: passo ${index + 1} de ${total}`}
        >
          <div
            className="h-full bg-primary transition-[width] duration-500 ease-out motion-reduce:transition-none"
            style={{ width: `${pct}%` }}
          />
        </div>

        <header className="flex shrink-0 items-center gap-2 px-2 py-1.5 pt-[max(0.375rem,env(safe-area-inset-top))] sm:pt-1.5">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={handleBack}
            disabled={isFirst || busy}
            aria-label="Voltar"
            className={cn("h-11 w-11 shrink-0 rounded-full text-muted-foreground", isFirst && "invisible")}
          >
            <ChevronLeft className="h-5 w-5" aria-hidden />
          </Button>
          <div className="min-w-0 flex-1 text-center">
            <DialogTitle className="truncate text-sm font-semibold leading-tight">{title}</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground" data-testid="step-flow-progress">
              Passo {index + 1} de {total}
            </DialogDescription>
          </div>
          <DialogClose asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={submitting}
              aria-label="Fechar"
              className="h-11 w-11 shrink-0 rounded-full text-muted-foreground"
            >
              <X className="h-5 w-5" aria-hidden />
            </Button>
          </DialogClose>
        </header>

        <div
          ref={bodyRef}
          data-testid="step-flow-body"
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-6 [-webkit-overflow-scrolling:touch]"
        >
          {step && (
            <div
              key={step.id}
              data-step-id={step.id}
              className={cn(
                "mx-auto flex w-full max-w-lg flex-col gap-5 animate-in fade-in duration-300 motion-reduce:animate-none",
                direction === "forward" ? "slide-in-from-right-4" : "slide-in-from-left-4",
              )}
            >
              <div className="space-y-1.5">
                <h2 className="font-display text-2xl font-semibold leading-tight">{step.question}</h2>
                {step.incentive && <p className="text-sm text-muted-foreground">{step.incentive}</p>}
              </div>
              {step.content}
              {error && (
                <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  {error}
                </p>
              )}
            </div>
          )}
        </div>

        <footer
          className={cn(
            "shrink-0 border-t bg-background px-5 pt-3",
            vv.keyboardOpen ? "pb-3" : "pb-[max(0.75rem,env(safe-area-inset-bottom))]",
          )}
        >
          <div className="mx-auto flex w-full max-w-lg flex-col gap-2">
            <Button
              type="button"
              // Mantém o foco no campo: o teclado não fecha ao tocar em Continuar.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void handleNext()}
              disabled={busy}
              className="min-h-12 w-full text-base"
            >
              {submitting && isLast ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                  Salvando...
                </>
              ) : (
                primaryLabel
              )}
            </Button>
            {step?.optional && !isLast && (
              <Button
                type="button"
                variant="ghost"
                onClick={handleSkip}
                disabled={busy}
                className="min-h-11 w-full text-muted-foreground"
              >
                Pular
              </Button>
            )}
          </div>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

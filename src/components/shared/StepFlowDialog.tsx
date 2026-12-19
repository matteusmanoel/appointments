import { type KeyboardEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, Loader2, Pencil, X } from "lucide-react";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  isSheetViewport,
  sheetKeyboardStyle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useVisualViewport } from "@/hooks/use-visual-viewport";
import { cn } from "@/lib/utils";

/** Resultado da validação de uma etapa: mensagem de erro, ou vazio quando está tudo certo. */
export type StepValidationResult = string | null | undefined | void;

export type StepFlowStep = {
  /** Identificador estável da etapa (usado em chave de animação, testes e no lápis do "Confere?"). */
  id: string;
  /** Pergunta principal (título grande). */
  question: string;
  /** Subtítulo curto de incentivo. */
  incentive?: string;
  /** Conteúdo da etapa (campos, cards). */
  content: ReactNode;
  /** Valida antes de avançar. Retorne a mensagem de erro para bloquear o avanço. */
  validate?: () => StepValidationResult | Promise<StepValidationResult>;
  /** Etapa opcional: mostra o botão "Pular". */
  optional?: boolean;
  /** Chamado ao pular (ex.: limpar campos opcionais). */
  onSkip?: () => void;
  /** Quando true, a etapa é pulada automaticamente (ex.: Filial com uma única unidade). */
  skip?: boolean;
  /** Texto do botão principal nesta etapa (padrão: "Continuar"; na última sem revisão, `submitLabel`). */
  nextLabel?: string;
};

/** Linha da tela de revisão "Confere?". Com `stepId`, a linha vira botão com lápis que abre a etapa. */
export type StepReviewItem = {
  label: string;
  value: ReactNode;
  /** Etapa que edita este valor (modo "Ajuste"). Sem `stepId`, a linha é só leitura. */
  stepId?: string;
  hidden?: boolean;
};

export interface StepFlowDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Nome do fluxo (ex.: "Novo cliente", "Editar serviço"). */
  title: string;
  steps: StepFlowStep[];
  /** Chamado ao confirmar (no "Confere?" ou na última etapa quando não há revisão). */
  onSubmit: () => void | Promise<void>;
  /** Texto do botão final (ex.: "Cadastrar cliente", "Salvar"). */
  submitLabel: string;
  /** Estado de envio (desabilita botões e mostra loading). */
  submitting?: boolean;
  /** Avisado sempre que a tela visível muda (id da etapa ou `STEP_FLOW_REVIEW_ID`). */
  onStepChange?: (stepId: string) => void;
  /** Etapa inicial ao abrir (id). Padrão: a primeira visível (ou o "Confere?" no modo edição). */
  initialStepId?: string;
  /**
   * "create" (padrão): percorre as etapas e termina no "Confere?".
   * "edit": abre direto no "Confere?" com os valores atuais; o lápis ajusta campo a campo.
   */
  mode?: "create" | "edit";
  /** Linhas da tela de revisão "Confere?". Sem itens, a última etapa envia direto (fluxo legado). */
  reviewItems?: StepReviewItem[];
  /** Título da tela de revisão. Padrão: "Confere?". */
  reviewTitle?: string;
  /** Subtítulo da tela de revisão. */
  reviewIncentive?: string;
  /** Conteúdo extra abaixo da lista de revisão (avisos, toggles). */
  reviewFooter?: ReactNode;
  /** Ação discreta abaixo do botão principal no "Confere?" (ex.: "Mais detalhes"). */
  secondaryAction?: { label: string; onClick: () => void; disabled?: boolean };
}

export const STEP_FLOW_REVIEW_ID = "__review__";

function isSimpleTextInput(el: EventTarget | null): el is HTMLInputElement {
  if (!(el instanceof HTMLInputElement)) return false;
  return !["button", "submit", "reset", "checkbox", "radio", "range", "file", "color", "hidden"].includes(el.type);
}

function hasValue(value: ReactNode): boolean {
  return !(value === null || value === undefined || value === false || value === "");
}

/** Texto plano de um valor (para aria-label). */
function plainText(value: ReactNode): string {
  if (typeof value === "string" || typeof value === "number") return String(value);
  return "";
}

/** Barra de progresso contínua com rótulo à direita ("2/5", "Revisão", "Ajuste"). */
function StepProgress({ pct, label, srLabel }: { pct: number; label: string; srLabel: string }) {
  return (
    <div className="flex items-center gap-3">
      <div
        className="h-2 flex-1 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
        aria-label={srLabel}
      >
        <div
          className="h-full rounded-full bg-primary transition-all duration-300 ease-out motion-reduce:transition-none"
          style={{ width: `${pct}%` }}
        />
      </div>
      <span
        data-testid="step-flow-progress"
        className="min-w-[3.25rem] shrink-0 text-right text-xs font-medium tabular-nums text-muted-foreground"
      >
        {label}
      </span>
    </div>
  );
}

/** Lista "Confere?": cada linha editável é um botão com lápis. */
export function StepReviewList({
  items,
  onEdit,
  disabled,
}: {
  items: StepReviewItem[];
  onEdit: (stepId: string) => void;
  disabled?: boolean;
}) {
  const visible = items.filter((i) => !i.hidden);
  return (
    <ul className="border-b border-border" data-testid="step-flow-review-list">
      {visible.map((item) => {
        const shown = hasValue(item.value) ? item.value : "—";
        const inner = (
          <>
            <span className="min-w-0 flex-1">
              <span className="block text-xs text-muted-foreground">{item.label}</span>
              <span className="mt-0.5 block text-sm font-semibold text-foreground line-clamp-2 break-words">
                {shown}
              </span>
            </span>
            {item.stepId && <Pencil className="h-4 w-4 shrink-0 text-primary" aria-hidden />}
          </>
        );
        const valueText = plainText(item.value) || (hasValue(item.value) ? "" : "vazio");
        return (
          <li key={item.label} className="border-t border-border">
            {item.stepId ? (
              <button
                type="button"
                disabled={disabled}
                onClick={() => onEdit(item.stepId!)}
                aria-label={valueText ? `Editar ${item.label}: ${valueText}` : `Editar ${item.label}`}
                className="flex min-h-14 w-full items-center justify-between gap-3 py-3 text-left transition-colors touch-manipulation hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
              >
                {inner}
              </button>
            ) : (
              <div className="flex min-h-14 w-full items-center justify-between gap-3 py-3">{inner}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Fluxo passo a passo (estilo Typeform) com tela de revisão "Confere?".
 * - Mobile (< 768px): bottom-sheet alto (88dvh) com puxador, título + X, barra de progresso e "< Voltar";
 *   acompanha o viewport visual (teclado iOS não cobre o CTA).
 * - Desktop: modal centralizado.
 * - Criação: etapas 1 a 1 → "Confere?" (lápis por campo) → Salvar.
 * - Edição (`mode="edit"`): abre no "Confere?"; o lápis abre a etapa em modo "Ajuste" e volta ao "Confere?".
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
  mode = "create",
  reviewItems,
  reviewTitle = "Confere?",
  reviewIncentive,
  reviewFooter,
  secondaryAction,
}: StepFlowDialogProps) {
  const visibleSteps = useMemo(() => steps.filter((s) => !s.skip), [steps]);
  const hasReview = !!reviewItems;
  const [currentId, setCurrentId] = useState<string | null>(null);
  /** Etapa aberta a partir do "Confere?": Continuar/Voltar retornam para a revisão. */
  const [adjusting, setAdjusting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [direction, setDirection] = useState<"forward" | "back">("forward");
  const [validating, setValidating] = useState(false);
  const busyRef = useRef(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  // Ao abrir: criação começa na primeira etapa (ou a inicial pedida); edição abre no "Confere?".
  useEffect(() => {
    if (!open) return;
    let first: string | null;
    if (initialStepId === STEP_FLOW_REVIEW_ID && hasReview) first = STEP_FLOW_REVIEW_ID;
    else if (initialStepId && visibleSteps.some((s) => s.id === initialStepId)) first = initialStepId;
    else if (mode === "edit" && hasReview) first = STEP_FLOW_REVIEW_ID;
    else first = visibleSteps[0]?.id ?? (hasReview ? STEP_FLOW_REVIEW_ID : null);
    setCurrentId(first);
    setAdjusting(false);
    setError(null);
    setDirection("forward");
    busyRef.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const onReview = hasReview && currentId === STEP_FLOW_REVIEW_ID;
  // Se a etapa atual deixar de ser visível (ex.: lista de filiais mudou), cai na mais próxima válida.
  const index = onReview
    ? visibleSteps.length
    : Math.max(
        0,
        visibleSteps.findIndex((s) => s.id === currentId),
      );
  const step = onReview ? undefined : visibleSteps[index];
  const total = visibleSteps.length;
  const isFirst = index === 0;
  const isLastStep = index === total - 1;
  const screenId = onReview ? STEP_FLOW_REVIEW_ID : step?.id;

  useEffect(() => {
    if (open && screenId) onStepChange?.(screenId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, screenId]);

  // Rola o corpo para o topo ao trocar de tela.
  useEffect(() => {
    bodyRef.current?.scrollTo?.({ top: 0 });
  }, [screenId]);

  const goToId = useCallback((id: string, dir: "forward" | "back", adjust = false) => {
    setDirection(dir);
    setError(null);
    setAdjusting(adjust);
    setCurrentId(id);
  }, []);

  const goTo = useCallback(
    (nextIndex: number, dir: "forward" | "back") => {
      const target = visibleSteps[nextIndex];
      if (target) goToId(target.id, dir);
    },
    [goToId, visibleSteps],
  );

  const openAdjust = useCallback(
    (stepId: string) => {
      if (submitting || !visibleSteps.some((s) => s.id === stepId)) return;
      goToId(stepId, "forward", true);
    },
    [goToId, submitting, visibleSteps],
  );

  const backToReview = useCallback(() => goToId(STEP_FLOW_REVIEW_ID, "back"), [goToId]);

  const canGoBack = onReview ? mode !== "edit" && total > 0 : adjusting || !isFirst;

  const handleBack = useCallback(() => {
    if (submitting || !canGoBack) return;
    if (onReview) {
      goTo(total - 1, "back");
    } else if (adjusting) {
      backToReview();
    } else {
      goTo(index - 1, "back");
    }
  }, [adjusting, backToReview, canGoBack, goTo, index, onReview, submitting, total]);

  const submit = useCallback(async () => {
    // No "Confere?" revalida todas as etapas obrigatórias: se alguma falhar, abre ela em "Ajuste".
    if (hasReview) {
      for (const s of visibleSteps) {
        if (!s.validate || s.optional) continue;
        const result = await s.validate();
        if (typeof result === "string" && result.length > 0) {
          goToId(s.id, "back", true);
          setError(result);
          return;
        }
      }
    }
    await onSubmit();
  }, [goToId, hasReview, onSubmit, visibleSteps]);

  const handleNext = useCallback(async () => {
    if (busyRef.current || submitting) return;
    if (!onReview && !step) return;
    busyRef.current = true;
    setValidating(true);
    try {
      if (onReview) {
        await submit();
        return;
      }
      const result = step!.validate ? await step!.validate() : null;
      if (typeof result === "string" && result.length > 0) {
        setError(result);
        return;
      }
      setError(null);
      if (adjusting) {
        backToReview();
      } else if (isLastStep) {
        if (hasReview) goToId(STEP_FLOW_REVIEW_ID, "forward");
        else await onSubmit();
      } else {
        goTo(index + 1, "forward");
      }
    } finally {
      busyRef.current = false;
      setValidating(false);
    }
  }, [adjusting, backToReview, goTo, goToId, hasReview, index, isLastStep, onReview, onSubmit, step, submit, submitting]);

  const handleSkip = useCallback(() => {
    if (!step || submitting) return;
    step.onSkip?.();
    if (adjusting) backToReview();
    else if (isLastStep && hasReview) goToId(STEP_FLOW_REVIEW_ID, "forward");
    else if (!isLastStep) goTo(index + 1, "forward");
  }, [adjusting, backToReview, goTo, goToId, hasReview, index, isLastStep, step, submitting]);

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    // Só inputs de texto simples: textarea (quebra de linha), selects e botões mantêm o comportamento padrão.
    if (!isSimpleTextInput(e.target)) return;
    e.preventDefault();
    void handleNext();
  };

  // Mobile: sheet alto que, com o teclado aberto, ocupa a área visível logo acima dele.
  const vv = useVisualViewport(open);
  const sheetStyle = open && isSheetViewport() ? sheetKeyboardStyle(vv, { fill: true }) : undefined;

  let pct: number;
  let progressLabel: string;
  let srProgress: string;
  if (onReview) {
    pct = 100;
    progressLabel = "Revisão";
    srProgress = "Revisão final";
  } else if (adjusting) {
    pct = total > 0 ? ((index + 1) / total) * 100 : 0;
    progressLabel = "Ajuste";
    srProgress = `Ajustando: passo ${index + 1} de ${total}`;
  } else {
    pct = total > 0 ? ((index + 1) / (total + (hasReview ? 1 : 0))) * 100 : 0;
    progressLabel = `${index + 1}/${total}`;
    srProgress = `Progresso: passo ${index + 1} de ${total}`;
  }

  const busy = submitting || validating;
  const submitsHere = onReview || (!hasReview && isLastStep && !adjusting);
  const primaryLabel = submitsHere ? submitLabel : (step?.nextLabel ?? "Continuar");
  const showSkip = !!step?.optional && (adjusting || hasReview || !isLastStep);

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
        swipeToDismiss={!submitting}
        style={sheetStyle}
        data-testid="step-flow-dialog"
        className={cn(
          "gap-0 overflow-hidden p-0 sm:p-0",
          "max-md:h-[88dvh] max-md:max-h-[88dvh] max-md:pb-0",
          "md:h-[560px] md:max-h-[85dvh] md:w-[540px] md:max-w-[calc(100vw-2rem)]",
        )}
        onKeyDown={handleKeyDown}
        onInteractOutside={(e) => {
          if (submitting) e.preventDefault();
        }}
      >
        <header className="shrink-0 space-y-3 px-5 pb-2 pt-2 md:pt-5">
          <div className="flex items-center justify-between gap-3">
            <DialogTitle className="min-w-0 truncate text-base font-semibold leading-snug">{title}</DialogTitle>
            <DialogClose asChild>
              <button
                type="button"
                disabled={submitting}
                aria-label="Fechar"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-secondary/80 text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 touch-manipulation"
              >
                <X className="h-5 w-5" aria-hidden />
              </button>
            </DialogClose>
          </div>
          <DialogDescription className="sr-only">{srProgress}</DialogDescription>
          <StepProgress pct={pct} label={progressLabel} srLabel={srProgress} />
          <div className="flex min-h-9 items-center">
            {canGoBack && (
              <button
                type="button"
                onClick={handleBack}
                disabled={busy}
                className="-ml-1 flex min-h-9 items-center gap-1 rounded-md px-1 text-sm font-medium text-primary transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 touch-manipulation"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden />
                Voltar
              </button>
            )}
          </div>
        </header>

        <div
          ref={bodyRef}
          data-testid="step-flow-body"
          className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-5 pb-6 pt-2 [-webkit-overflow-scrolling:touch]"
        >
          {onReview ? (
            <div
              key={STEP_FLOW_REVIEW_ID}
              data-step-id={STEP_FLOW_REVIEW_ID}
              className="mx-auto my-auto flex w-full max-w-lg flex-col gap-5 animate-in fade-in duration-300 motion-reduce:animate-none"
            >
              <div className="space-y-1.5">
                <h2 className="text-2xl font-bold leading-tight tracking-tight">{reviewTitle}</h2>
                {reviewIncentive && <p className="text-sm text-muted-foreground">{reviewIncentive}</p>}
              </div>
              <StepReviewList items={reviewItems ?? []} onEdit={openAdjust} disabled={busy} />
              {reviewFooter}
              {error && (
                <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  {error}
                </p>
              )}
            </div>
          ) : (
            step && (
              <div
                key={step.id}
                data-step-id={step.id}
                className={cn(
                  "mx-auto my-auto flex w-full max-w-lg flex-col gap-5 animate-in fade-in duration-300 motion-reduce:animate-none",
                  direction === "forward" ? "slide-in-from-right-4" : "slide-in-from-left-4",
                )}
              >
                <div className="space-y-1.5">
                  <h2 className="text-2xl font-bold leading-tight tracking-tight">{step.question}</h2>
                  {step.incentive && <p className="text-sm text-muted-foreground">{step.incentive}</p>}
                </div>
                {step.content}
                {error && (
                  <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                    {error}
                  </p>
                )}
              </div>
            )
          )}
        </div>

        <footer
          data-testid="step-flow-footer"
          className={cn(
            "shrink-0 border-t border-border bg-background px-5 pt-3",
            "pb-[max(0.75rem,var(--sheet-safe-bottom,env(safe-area-inset-bottom)))]",
          )}
        >
          <div className="mx-auto flex w-full max-w-lg flex-col gap-2">
            <Button
              type="button"
              // Mantém o foco no campo: o teclado não fecha ao tocar em Continuar.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void handleNext()}
              disabled={busy}
              className="min-h-12 w-full rounded-full text-base font-semibold"
            >
              {submitting && submitsHere ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                  Salvando...
                </>
              ) : (
                primaryLabel
              )}
            </Button>
            {showSkip && (
              <Button
                type="button"
                variant="ghost"
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleSkip}
                disabled={busy}
                className="min-h-11 w-full rounded-full text-muted-foreground"
              >
                Pular
              </Button>
            )}
            {onReview && secondaryAction && (
              <Button
                type="button"
                variant="ghost"
                onClick={secondaryAction.onClick}
                disabled={busy || secondaryAction.disabled}
                className="min-h-11 w-full rounded-full text-sm text-muted-foreground"
              >
                {secondaryAction.label}
              </Button>
            )}
          </div>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

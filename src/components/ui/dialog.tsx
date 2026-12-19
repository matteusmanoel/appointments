import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";

import { cn } from "@/lib/utils";
import {
  handleFocusScroll,
  useVisualViewport,
  type VisualViewportState,
} from "@/hooks/use-visual-viewport";
import { useSheetDragToDismiss } from "@/hooks/use-sheet-drag";

/** Abaixo deste valor (px) os modais viram bottom-sheet (mesmo breakpoint do Tailwind `md`). */
export const SHEET_BREAKPOINT = 768;

export function isSheetViewport(): boolean {
  return typeof window !== "undefined" && window.innerWidth < SHEET_BREAKPOINT;
}

/**
 * Classes do bottom-sheet no mobile (< 768px). Aplicadas com o prefixo `max-md:` para que,
 * no desktop, as classes do modal centralizado (e as sobrescritas de cada tela) continuem valendo.
 */
export const SHEET_MOBILE_CLASSES = cn(
  "max-md:inset-x-0 max-md:bottom-0 max-md:top-auto max-md:left-0 max-md:right-0",
  "max-md:translate-x-0 max-md:translate-y-0",
  "max-md:w-full max-md:max-w-none max-md:max-h-[min(92dvh,calc(100dvh-var(--safe-top,0px)-0.5rem))]",
  "max-md:rounded-t-3xl max-md:rounded-b-none max-md:border-x-0 max-md:border-b-0 max-md:border-t",
  "max-md:shadow-2xl",
  "max-md:data-[state=open]:slide-in-from-bottom-full max-md:data-[state=closed]:slide-out-to-bottom-full",
  "max-md:data-[state=open]:slide-in-from-left-0 max-md:data-[state=closed]:slide-out-to-left-0",
  "max-md:data-[state=open]:zoom-in-100 max-md:data-[state=closed]:zoom-out-100",
  "max-md:duration-300",
);

/** Puxador (drag handle) do bottom-sheet; escondido no desktop. */
export const SheetHandle = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement> & { pillClassName?: string }
>(({ className, pillClassName, ...props }, ref) => (
  <div
    ref={ref}
    data-testid="sheet-handle"
    aria-hidden
    className={cn(
      "flex shrink-0 touch-none justify-center pb-1 pt-2.5 md:hidden",
      className,
    )}
    {...props}
  >
    <div
      className={cn(
        "h-1.5 w-10 rounded-full bg-muted-foreground/30",
        pillClassName,
      )}
    />
  </div>
));
SheetHandle.displayName = "SheetHandle";

/**
 * Estilo inline do bottom-sheet com o teclado virtual aberto (iOS/Android): o sheet encosta
 * logo acima do teclado e limita a altura à área visível. Também publica `--sheet-safe-bottom`
 * (safe-area só com teclado fechado) para os rodapés.
 */
export function sheetKeyboardStyle(
  vv: VisualViewportState,
  opts?: { fill?: boolean },
): React.CSSProperties {
  const style: Record<string, string> = {};
  if (vv.keyboardOpen && vv.height) {
    style["--sheet-safe-bottom"] = "0px";
    style.top = opts?.fill ? `${vv.offsetTop + 8}px` : "auto";
    style.bottom = `${vv.keyboardInset}px`;
    style.maxHeight = `${vv.height - 8}px`;
    if (opts?.fill) style.height = `${vv.height - 8}px`;
  } else {
    style["--sheet-safe-bottom"] = "env(safe-area-inset-bottom)";
  }
  return style as React.CSSProperties;
}

const Dialog = DialogPrimitive.Root;

const DialogTrigger = DialogPrimitive.Trigger;

const DialogPortal = DialogPrimitive.Portal;

const DialogClose = DialogPrimitive.Close;

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      "fixed inset-0 z-50 bg-black/70 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className,
    )}
    {...props}
  />
));
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

type DialogContentProps = React.ComponentPropsWithoutRef<
  typeof DialogPrimitive.Content
> & {
  /**
   * Como reagir ao teclado virtual:
   * - "center" (padrão): no mobile o bottom-sheet encosta acima do teclado; no desktop recentra;
   * - "fill": no mobile o sheet ocupa toda a área visível acima do teclado;
   * - "none": não ajusta (o conteúdo cuida disso).
   */
  keyboardMode?: "center" | "fill" | "none";
  /** Esconde o botão X padrão (para conteúdos que renderizam o próprio botão de fechar). */
  hideClose?: boolean;
  /** Classes extras do botão X padrão. */
  closeClassName?: string;
  /** Esconde o puxador do bottom-sheet no mobile. */
  hideHandle?: boolean;
  /** Classes extras do puxador (ex.: cor clara em modais de fundo escuro fixo). */
  handleClassName?: string;
  /** Arrastar o puxador para baixo fecha o sheet (mobile). Padrão: true. */
  swipeToDismiss?: boolean;
};

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  DialogContentProps
>(
  (
    {
      className,
      children,
      style,
      onFocusCapture,
      keyboardMode = "center",
      hideClose = false,
      closeClassName,
      hideHandle = false,
      handleClassName,
      swipeToDismiss = true,
      ...props
    },
    ref,
  ) => {
    const contentRef = React.useRef<HTMLDivElement | null>(null);
    const setRefs = React.useCallback(
      (node: HTMLDivElement | null) => {
        contentRef.current = node;
        if (typeof ref === "function") ref(node);
        else if (ref)
          (ref as React.MutableRefObject<HTMLDivElement | null>).current = node;
      },
      [ref],
    );

    // Teclado virtual (iOS): o campo focado e os botões do rodapé não podem ficar atrás do teclado.
    // Só ajustamos posição/altura do container; a rolagem fica a cargo do corpo interno.
    const vv = useVisualViewport(keyboardMode !== "none");
    let keyboardStyle: React.CSSProperties | undefined;
    if (keyboardMode !== "none") {
      if (isSheetViewport()) {
        keyboardStyle = sheetKeyboardStyle(vv, {
          fill: keyboardMode === "fill",
        });
      } else if (vv.keyboardOpen && vv.height) {
        keyboardStyle = {
          top: `${vv.offsetTop + vv.height / 2}px`,
          maxHeight: `${vv.height - 16}px`,
        };
      }
    }

    const drag = useSheetDragToDismiss({
      enabled: swipeToDismiss && !hideHandle,
      contentRef,
    });

    return (
      <DialogPortal>
        <DialogOverlay />
        <DialogPrimitive.Content
          ref={setRefs}
          data-sheet-mobile=""
          style={keyboardStyle ? { ...style, ...keyboardStyle } : style}
          onFocusCapture={(e) => {
            onFocusCapture?.(e);
            handleFocusScroll(e);
          }}
          className={cn(
            "fixed left-[50%] top-[50%] z-50 flex w-[calc(100vw-2rem)] max-w-[calc(100vw-2rem)] sm:max-w-lg max-h-[85dvh] translate-x-[-50%] translate-y-[-50%] flex-col gap-4 overflow-y-auto overscroll-contain rounded-2xl border bg-background p-4 sm:p-6 shadow-lg duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%]",
            SHEET_MOBILE_CLASSES,
            "max-md:pt-0 max-md:pb-[calc(1rem+var(--sheet-safe-bottom,0px))]",
            className,
          )}
          {...props}
        >
          {!hideHandle && (
            <SheetHandle
              {...drag.handlers}
              className="-mb-2"
              pillClassName={handleClassName}
            />
          )}
          {children}
          {!hideClose && (
            <DialogPrimitive.Close
              className={cn(
                "absolute right-2 top-2 z-10 flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground opacity-80 ring-offset-background transition-colors hover:bg-muted hover:text-foreground hover:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none touch-manipulation",
                "max-md:right-4 max-md:top-6 max-md:h-10 max-md:w-10 max-md:bg-secondary/80 max-md:text-foreground max-md:opacity-100",
                closeClassName,
              )}
            >
              <X className="h-5 w-5" />
              <span className="sr-only">Fechar</span>
            </DialogPrimitive.Close>
          )}
        </DialogPrimitive.Content>
      </DialogPortal>
    );
  },
);
DialogContent.displayName = DialogPrimitive.Content.displayName;

const DialogHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col space-y-1.5 pr-12 text-left max-md:min-h-10 max-md:justify-center",
      className,
    )}
    {...props}
  />
);
DialogHeader.displayName = "DialogHeader";

const DialogFooter = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col-reverse gap-2 md:flex-row md:justify-end md:gap-0 md:space-x-2",
      "max-md:[&>button]:min-h-11 max-md:[&>button]:w-full max-md:[&>button]:rounded-full",
      className,
    )}
    {...props}
  />
);
DialogFooter.displayName = "DialogFooter";

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn(
      "text-lg font-semibold leading-none tracking-tight max-md:text-base max-md:leading-snug",
      className,
    )}
    {...props}
  />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogClose,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
};

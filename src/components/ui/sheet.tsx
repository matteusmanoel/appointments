import * as SheetPrimitive from "@radix-ui/react-dialog";
import { cva, type VariantProps } from "class-variance-authority";
import { X } from "lucide-react";
import * as React from "react";

import { cn } from "@/lib/utils";
import { handleFocusScroll, useVisualViewport } from "@/hooks/use-visual-viewport";
import { useSwipeToDismiss } from "@/hooks/use-swipe-to-dismiss";

const Sheet = SheetPrimitive.Root;

const SheetTrigger = SheetPrimitive.Trigger;

const SheetClose = SheetPrimitive.Close;

const SheetPortal = SheetPrimitive.Portal;

const SheetOverlay = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Overlay
    className={cn(
      "fixed inset-0 z-50 bg-black/80 overscroll-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className,
    )}
    {...props}
    ref={ref}
  />
));
SheetOverlay.displayName = SheetPrimitive.Overlay.displayName;

const sheetVariants = cva(
  "fixed z-50 gap-4 bg-background p-6 shadow-lg overscroll-contain transition ease-[cubic-bezier(0.32,0.72,0,1)] will-change-transform data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:duration-200 data-[state=open]:duration-300 motion-reduce:animate-none",
  {
    variants: {
      side: {
        top: "inset-x-0 top-0 max-h-[100dvh] overflow-y-auto border-b pt-[calc(1.5rem+var(--safe-top,0px))] data-[state=closed]:slide-out-to-top data-[state=open]:slide-in-from-top",
        bottom:
          "inset-x-0 bottom-0 max-h-[calc(100dvh-1.5rem-var(--safe-top,0px))] overflow-y-auto rounded-t-2xl border-t pb-[max(1.5rem,env(safe-area-inset-bottom))] data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom",
        left: "inset-y-0 left-0 h-full touch-pan-y pt-[calc(1.5rem+var(--safe-top,0px))] w-full max-w-[100vw] border-r data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left sm:max-w-sm sm:w-64",
        right:
          "inset-y-0 right-0 h-full touch-pan-y pt-[calc(1.5rem+var(--safe-top,0px))] w-3/4 border-l data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right sm:max-w-sm",
      },
    },
    defaultVariants: {
      side: "right",
    },
  },
);

interface SheetContentProps
  extends React.ComponentPropsWithoutRef<typeof SheetPrimitive.Content>,
    VariantProps<typeof sheetVariants> {
  /**
   * Arrastar o painel no sentido da borda fecha (left → esquerda, right → direita).
   * Padrão: ligado para painéis laterais.
   */
  swipeToClose?: boolean;
  /** Texto acessível do botão de fechar (padrão: "Fechar"). */
  closeLabel?: string;
  /** Classes extras do botão de fechar (ex.: deixá-lo mais visível no menu mobile). */
  closeClassName?: string;
}

function assignRef<T>(ref: React.ForwardedRef<T>, value: T | null) {
  if (typeof ref === "function") ref(value);
  else if (ref) ref.current = value;
}

const SheetContent = React.forwardRef<React.ElementRef<typeof SheetPrimitive.Content>, SheetContentProps>(
  (
    {
      side = "right",
      className,
      children,
      swipeToClose,
      closeLabel = "Fechar",
      closeClassName,
      style,
      onFocusCapture,
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      onClickCapture,
      ...props
    },
    ref,
  ) => {
    const contentRef = React.useRef<HTMLDivElement | null>(null);
    const overlayRef = React.useRef<HTMLDivElement | null>(null);
    const closeRef = React.useRef<HTMLButtonElement | null>(null);
    const lateral = side === "left" || side === "right";
    const swipe = useSwipeToDismiss({
      enabled: (swipeToClose ?? true) && lateral,
      direction: side === "left" ? "left" : "right",
      contentRef,
      overlayRef,
      onDismiss: () => closeRef.current?.click(),
    });
    // Teclado virtual: painéis de baixo/laterais acompanham a área visível.
    const vv = useVisualViewport();
    const keyboardStyle: React.CSSProperties | undefined = vv.keyboardOpen && vv.height
      ? side === "bottom"
        ? { maxHeight: `${vv.height - 12}px`, bottom: `${vv.keyboardInset}px` }
        : lateral
          ? { height: `${vv.height}px`, top: `${vv.offsetTop}px`, overflowY: "auto" }
          : undefined
      : undefined;
    const setContentRef = React.useCallback(
      (node: HTMLDivElement | null) => {
        contentRef.current = node;
        assignRef(ref, node);
      },
      [ref],
    );
    const chain =
      <E,>(mine: (e: E) => void, theirs?: (e: E) => void) =>
      (e: E) => {
        theirs?.(e);
        mine(e);
      };

    return (
      <SheetPortal>
        <SheetOverlay ref={overlayRef} />
        <SheetPrimitive.Content
          ref={setContentRef}
          className={cn(sheetVariants({ side }), className)}
          style={keyboardStyle ? { ...style, ...keyboardStyle } : style}
          onFocusCapture={chain(handleFocusScroll, onFocusCapture)}
          onPointerDown={chain(swipe.onPointerDown, onPointerDown)}
          onPointerMove={chain(swipe.onPointerMove, onPointerMove)}
          onPointerUp={chain(swipe.onPointerUp, onPointerUp)}
          onPointerCancel={chain(swipe.onPointerCancel, onPointerCancel)}
          onClickCapture={chain(swipe.onClickCapture, onClickCapture)}
          {...props}
        >
          {children}
          <SheetPrimitive.Close
            ref={closeRef}
            aria-label={closeLabel}
            className={cn(
              "absolute right-2 top-2 inline-flex h-11 w-11 items-center justify-center rounded-full opacity-70 ring-offset-background transition-opacity hover:bg-secondary hover:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none",
              side !== "bottom" && "top-[calc(0.5rem+var(--safe-top,0px))]",
              closeClassName,
            )}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </SheetPrimitive.Close>
        </SheetPrimitive.Content>
      </SheetPortal>
    );
  },
);
SheetContent.displayName = SheetPrimitive.Content.displayName;

const SheetHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex flex-col space-y-2 text-center sm:text-left", className)} {...props} />
);
SheetHeader.displayName = "SheetHeader";

const SheetFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2", className)} {...props} />
);
SheetFooter.displayName = "SheetFooter";

const SheetTitle = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Title>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Title ref={ref} className={cn("text-lg font-semibold text-foreground", className)} {...props} />
));
SheetTitle.displayName = SheetPrimitive.Title.displayName;

const SheetDescription = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Description>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Description ref={ref} className={cn("text-sm text-muted-foreground", className)} {...props} />
));
SheetDescription.displayName = SheetPrimitive.Description.displayName;

export {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetOverlay,
  SheetPortal,
  SheetTitle,
  SheetTrigger,
};

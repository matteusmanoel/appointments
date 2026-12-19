import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";

import { cn } from "@/lib/utils";
import { handleFocusScroll, useVisualViewport } from "@/hooks/use-visual-viewport";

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
      "fixed inset-0 z-50 bg-black/80 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className,
    )}
    {...props}
  />
));
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

type DialogContentProps = React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
  /**
   * Como reagir ao teclado virtual no mobile:
   * - "center" (padrão): recentra o modal na área visível e limita a altura a ela;
   * - "fill": modal tela-cheia no mobile ocupa exatamente a área visível (acima do teclado);
   * - "none": não ajusta.
   */
  keyboardMode?: "center" | "fill" | "none";
  /** Esconde o botão X padrão (para conteúdos que renderizam o próprio botão de fechar). */
  hideClose?: boolean;
  /** Classes extras do botão X padrão. */
  closeClassName?: string;
};

const DialogContent = React.forwardRef<React.ElementRef<typeof DialogPrimitive.Content>, DialogContentProps>(
  (
    { className, children, style, onFocusCapture, keyboardMode = "center", hideClose = false, closeClassName, ...props },
    ref,
  ) => {
    // Teclado virtual (iOS): o campo focado e os botões do rodapé não podem ficar atrás do teclado.
    // Só ajustamos posição/altura do container; a rolagem fica a cargo do corpo interno
    // (flex-1 min-h-0 overflow-y-auto), sem overflow inline que conflite com o layout.
    const vv = useVisualViewport(keyboardMode !== "none");
    let keyboardStyle: React.CSSProperties | undefined;
    if (keyboardMode !== "none" && vv.keyboardOpen && vv.height) {
      const fill = keyboardMode === "fill" && typeof window !== "undefined" && window.innerWidth < 768;
      keyboardStyle = fill
        ? {
            top: `${vv.offsetTop}px`,
            height: `${vv.height}px`,
            maxHeight: `${vv.height}px`,
          }
        : {
            top: `${vv.offsetTop + vv.height / 2}px`,
            maxHeight: `${vv.height - 16}px`,
          };
    }
    return (
      <DialogPortal>
        <DialogOverlay />
        <DialogPrimitive.Content
          ref={ref}
          style={keyboardStyle ? { ...style, ...keyboardStyle } : style}
          onFocusCapture={(e) => {
            onFocusCapture?.(e);
            handleFocusScroll(e);
          }}
          className={cn(
            "fixed left-[50%] top-[50%] z-50 flex w-full max-w-[calc(100vw-1.5rem)] sm:max-w-lg max-h-[90dvh] translate-x-[-50%] translate-y-[-50%] flex-col gap-4 overflow-y-auto overscroll-contain rounded-2xl border bg-background p-4 sm:p-6 shadow-lg duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%]",
            className,
          )}
          {...props}
        >
          {children}
          {!hideClose && (
            <DialogPrimitive.Close
              className={cn(
                "absolute right-2 top-2 z-10 flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground opacity-80 ring-offset-background transition-colors hover:bg-muted hover:text-foreground hover:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none touch-manipulation",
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

const DialogHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex flex-col space-y-1.5 pr-10 text-left", className)} {...props} />
);
DialogHeader.displayName = "DialogHeader";

const DialogFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2", className)} {...props} />
);
DialogFooter.displayName = "DialogFooter";

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn("text-lg font-semibold leading-none tracking-tight", className)}
    {...props}
  />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description ref={ref} className={cn("text-sm text-muted-foreground", className)} {...props} />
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

import { ReactNode } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

interface EntityFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  contentClassName?: string;
  /** Ações extras no cabeçalho (ex.: botão "Editar" discreto ao lado do título). */
  headerActions?: ReactNode;
  /** Classes extras do rodapé (ex.: layout customizado de ações). */
  footerClassName?: string;
}

/**
 * Dialog reutilizável para formulários de entidade (criar/editar).
 * Mobile (< 768px): bottom-sheet ancorado na base (puxador, título à esquerda, X circular).
 * Estrutura mobile-first: header fixo, corpo rolável (`flex-1 min-h-0`) e footer fixo.
 * Com o teclado virtual aberto, o corpo encolhe e rola — os campos nunca ficam atrás do footer.
 */
export function EntityFormDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  contentClassName,
  headerActions,
  footerClassName,
}: EntityFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          "flex max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 sm:p-0 sm:max-w-xl md:max-w-2xl md:min-h-[320px] max-md:max-h-[92dvh] max-md:pb-0",
          contentClassName,
        )}
      >
        <DialogHeader className="shrink-0 border-b px-4 pb-3 pt-4 pr-14 sm:px-6 max-md:pt-3 max-md:pr-16">
          <DialogTitle className="leading-snug">{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
          {headerActions && <div className="flex flex-wrap items-center gap-2 pt-1">{headerActions}</div>}
        </DialogHeader>
        <div
          data-testid="entity-form-body"
          className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain scrollbar-thin px-4 py-4 sm:px-6"
        >
          {children}
        </div>
        {footer && (
          <div
            data-testid="entity-form-footer"
            className={cn(
              "grid shrink-0 grid-cols-2 gap-2 border-t bg-background px-4 py-3 pb-[max(0.75rem,var(--sheet-safe-bottom,env(safe-area-inset-bottom)))] sm:px-6",
              "[&>*]:w-full [&_button]:w-full max-md:[&_button]:min-h-11 max-md:[&_button]:rounded-full",
              footerClassName,
            )}
          >
            {footer}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Loader2, Maximize2 } from "lucide-react";
import { clientsApi } from "@/lib/api";
import { ClientDrawer } from "@/components/clients/ClientDrawer";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/** Classe de linha clicável com foco visível (lista de clientes). */
export const ROW_BUTTON_CLS =
  "flex w-full min-w-0 items-center gap-3 text-left rounded-md transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-0";

/** Pequeno spinner discreto para o cabeçalho do card (atualizando em segundo plano). */
export function InlineSpinner({ active, label = "Atualizando" }: { active: boolean; label?: string }) {
  if (!active) return null;
  return (
    <span role="status" aria-label={label} className="inline-flex items-center text-muted-foreground">
      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
    </span>
  );
}

/** Linhas de carregamento compactas, sem ocupar o card inteiro. */
export function InlineSkeletonRows({ count = 3 }: { count?: number }) {
  return (
    <div className="space-y-1 px-4 py-2" aria-busy="true" aria-label="Carregando">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 py-1.5">
          <div className="h-9 w-9 shrink-0 animate-pulse rounded-full bg-muted" />
          <div className="flex-1 space-y-1.5">
            <div className="h-3 w-2/5 animate-pulse rounded bg-muted" />
            <div className="h-2.5 w-3/5 animate-pulse rounded bg-muted/70" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function ExpandButton({ onClick, label = "Expandir" }: { onClick: () => void; label?: string }) {
  return (
    <Button type="button" variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-xs" onClick={onClick}>
      <Maximize2 className="h-3.5 w-3.5" aria-hidden />
      {label}
    </Button>
  );
}

export function MoreHint({ hidden, onClick }: { hidden: number; onClick: () => void }) {
  if (hidden <= 0) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full px-4 py-2.5 text-center text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      +{hidden} {hidden === 1 ? "item" : "itens"}. Expandir para ver tudo
    </button>
  );
}

/** Diálogo amplo com lista completa e rolagem interna. */
export function ExpandDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  className,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn("flex h-[80dvh] flex-col gap-0 p-0 sm:max-w-2xl", className)}>
        <DialogHeader className="shrink-0 border-b p-4 pr-12 text-left sm:p-6 sm:pr-12">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description ?? "Lista completa."}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto" data-testid="expand-dialog-body">
          {children}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Abre o ClientDrawer para um cliente (carrega por id, reaproveitando cache). */
export function ClientDrawerHost({ clientId, onClose }: { clientId: string | null; onClose: () => void }) {
  const navigate = useNavigate();
  const { data } = useQuery({
    queryKey: ["clients", clientId],
    queryFn: () => clientsApi.get(clientId as string),
    enabled: !!clientId,
    staleTime: 60_000,
  });
  return (
    <ClientDrawer
      client={clientId ? (data ?? null) : null}
      onClose={onClose}
      onEdit={(c) => {
        onClose();
        navigate(`/app/clientes?editar=${c.id}`);
      }}
    />
  );
}

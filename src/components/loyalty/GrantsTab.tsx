import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { CalendarClock, Check, Gift, Search, StickyNote } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { loyaltyApi, type LoyaltyGrant } from "@/lib/api";
import { toastError, toastSuccess } from "@/lib/toast-helpers";
import { cn } from "@/lib/utils";
import {
  GRANT_STATUS_LABELS,
  benefitLabel,
  countGrantsByStatus,
  filterGrants,
  getExpiryInfo,
  type GrantStatusFilter,
} from "./rewardUtils";

const CHIPS: Array<{ value: GrantStatusFilter; label: string }> = [
  { value: "all", label: "Todos" },
  { value: "available", label: "Disponíveis" },
  { value: "redeemed", label: "Resgatados" },
  { value: "expired", label: "Expirados" },
  { value: "canceled", label: "Cancelados" },
];

const STATUS_STYLES: Record<LoyaltyGrant["status"], string> = {
  available: "badge-success",
  redeemed: "badge-info",
  expired: "badge-warning",
  canceled: "bg-muted text-muted-foreground border border-border px-2.5 py-0.5 rounded-full text-xs font-medium",
};

interface Props {
  grants: LoyaltyGrant[];
  loading: boolean;
  onAssign: () => void;
}

export function GrantsTab({ grants, loading, onAssign }: Props) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<GrantStatusFilter>("all");
  const [query, setQuery] = useState("");
  const [cancelTarget, setCancelTarget] = useState<LoyaltyGrant | null>(null);

  const counts = useMemo(() => countGrantsByStatus(grants), [grants]);
  const visible = useMemo(() => filterGrants(grants, status, query), [grants, status, query]);

  const redeem = useMutation({
    mutationFn: (id: string) => loyaltyApi.redeemGrant(id),
    onSuccess: () => {
      toastSuccess("Prêmio marcado como resgatado.");
      queryClient.invalidateQueries({ queryKey: ["loyalty"] });
    },
    onError: (e) => toastError("Não foi possível marcar como resgatado.", e),
  });

  const cancel = useMutation({
    mutationFn: (id: string) => loyaltyApi.cancelGrant(id),
    onSuccess: () => {
      toastSuccess("Prêmio cancelado.");
      queryClient.invalidateQueries({ queryKey: ["loyalty"] });
    },
    onError: (e) => toastError("Não foi possível cancelar o prêmio.", e),
  });

  if (loading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-28 w-full" />
      </div>
    );
  }

  if (grants.length === 0) {
    return (
      <EmptyState
        icon={<Gift className="h-10 w-10" />}
        title="Nenhum prêmio atribuído ainda"
        description="Atribua um prêmio a um cliente para começar a acompanhar os resgates."
        action={<Button onClick={onAssign}>Atribuir prêmio</Button>}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar por cliente, telefone ou prêmio"
            className="pl-9"
            aria-label="Buscar prêmios atribuídos"
          />
        </div>
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 scrollbar-thin">
          {CHIPS.map((c) => (
            <Button
              key={c.value}
              type="button"
              size="sm"
              variant={status === c.value ? "default" : "outline"}
              className="h-8 shrink-0 rounded-full text-xs"
              onClick={() => setStatus(c.value)}
            >
              {c.label} ({counts[c.value]})
            </Button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <EmptyState
          icon={<Search className="h-8 w-8" />}
          title="Nenhum prêmio encontrado"
          description="Nenhum resultado para esse filtro ou busca. Tente outro status ou termo."
        />
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {visible.map((g) => (
            <GrantCard
              key={g.id}
              grant={g}
              redeeming={redeem.isPending && redeem.variables === g.id}
              onRedeem={() => redeem.mutate(g.id)}
              onCancel={() => setCancelTarget(g)}
            />
          ))}
        </div>
      )}

      <ConfirmDialog
        open={!!cancelTarget}
        onOpenChange={(o) => !o && setCancelTarget(null)}
        title="Cancelar este prêmio?"
        description={
          cancelTarget
            ? `O prêmio "${cancelTarget.reward_name}" de ${cancelTarget.client_name} deixará de estar disponível. Pontos já debitados não são devolvidos.`
            : ""
        }
        confirmLabel="Cancelar prêmio"
        cancelLabel="Voltar"
        onConfirm={async () => {
          if (cancelTarget) await cancel.mutateAsync(cancelTarget.id).catch(() => undefined);
        }}
      />
    </div>
  );
}

function GrantCard({
  grant: g,
  redeeming,
  onRedeem,
  onCancel,
}: {
  grant: LoyaltyGrant;
  redeeming: boolean;
  onRedeem: () => void;
  onCancel: () => void;
}) {
  const expiry = getExpiryInfo(g);
  return (
    <div className="stat-card !p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-medium text-foreground">{g.client_name}</p>
          <p className="truncate text-xs text-muted-foreground">{g.client_phone}</p>
        </div>
        <span className={cn("shrink-0", STATUS_STYLES[g.status])}>{GRANT_STATUS_LABELS[g.status]}</span>
      </div>

      <div className="space-y-1.5">
        <p className="text-sm font-semibold">{g.reward_name}</p>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="secondary">{benefitLabel(g)}</Badge>
          {g.reward_type === "service_free" && g.service_name && <Badge variant="outline">{g.service_name}</Badge>}
          <Badge variant="outline">{g.source === "automatic" ? "Automático" : "Manual"}</Badge>
          {g.points_spent > 0 && <Badge variant="outline">−{g.points_spent} pts</Badge>}
        </div>
        {g.notes && (
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
            <StickyNote className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="break-words">{g.notes}</span>
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>Atribuído em {format(new Date(g.granted_at), "dd/MM/yyyy")}</span>
        <span
          className={cn(
            "inline-flex items-center gap-1",
            expiry.tone === "warning" && "font-medium text-warning",
            expiry.tone === "expired" && "font-medium text-destructive",
          )}
        >
          <CalendarClock className="h-3.5 w-3.5" />
          {expiry.label}
        </span>
        {g.status === "redeemed" && g.redeemed_at && (
          <span>Resgatado em {format(new Date(g.redeemed_at), "dd/MM/yyyy")}</span>
        )}
      </div>

      {g.status === "available" && (
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button size="sm" className="sm:flex-1" onClick={onRedeem} disabled={redeeming}>
            <Check className="mr-1.5 h-4 w-4" />
            {redeeming ? "Marcando…" : "Marcar como resgatado"}
          </Button>
          <Button size="sm" variant="outline" onClick={onCancel} disabled={redeeming}>
            Cancelar
          </Button>
        </div>
      )}
    </div>
  );
}

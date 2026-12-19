import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Gift, Pencil, Plus, Trash2 } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { loyaltyApi, type LoyaltyReward } from "@/lib/api";
import { toastError, toastSuccess } from "@/lib/toast-helpers";
import { cn } from "@/lib/utils";
import { RewardTypeIcon } from "./RewardTypeSelector";
import type { RewardPrefill } from "./RewardFormDialog";
import { REWARD_TEMPLATES, REWARD_TYPE_LABELS, benefitLabel, pointsLabel } from "./rewardUtils";

interface Props {
  rewards: LoyaltyReward[];
  loading: boolean;
  onCreate: (prefill?: RewardPrefill) => void;
  onEdit: (reward: LoyaltyReward) => void;
  onAssign: (reward: LoyaltyReward) => void;
}

export function CatalogTab({ rewards, loading, onCreate, onEdit, onAssign }: Props) {
  const queryClient = useQueryClient();
  const [deleteTarget, setDeleteTarget] = useState<LoyaltyReward | null>(null);

  const toggle = useMutation({
    mutationFn: (r: LoyaltyReward) => loyaltyApi.updateReward(r.id, { active: !r.active }),
    onSuccess: (updated) => {
      toastSuccess(updated.active ? "Prêmio ativado." : "Prêmio pausado.");
      queryClient.invalidateQueries({ queryKey: ["loyalty"] });
    },
    onError: (e) => toastError("Não foi possível alterar o prêmio.", e),
  });

  const remove = useMutation({
    mutationFn: (id: string) => loyaltyApi.deleteReward(id),
    onSuccess: () => {
      toastSuccess("Prêmio excluído do catálogo.");
      queryClient.invalidateQueries({ queryKey: ["loyalty"] });
    },
    onError: (e) => toastError("Não foi possível excluir o prêmio.", e),
  });

  if (loading) {
    return (
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-48 rounded-lg" />
        ))}
      </div>
    );
  }

  if (rewards.length === 0) {
    return (
      <EmptyState
        icon={<Gift className="h-10 w-10" />}
        title="Monte seu catálogo de prêmios"
        description="Crie prêmios para oferecer aos clientes fiéis. Comece com uma sugestão:"
        action={
          <div className="flex max-w-md flex-wrap justify-center gap-2">
            {REWARD_TEMPLATES.map((t) => (
              <Button
                key={t.label}
                size="sm"
                variant="outline"
                className="rounded-full"
                onClick={() => onCreate({ name: t.name, reward_type: t.reward_type, discount_value: t.discount_value })}
              >
                {t.label}
              </Button>
            ))}
            <Button size="sm" className="rounded-full" onClick={() => onCreate()}>
              <Plus className="mr-1 h-4 w-4" />
              Criar do zero
            </Button>
          </div>
        }
      />
    );
  }

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {rewards.map((r) => (
          <div
            key={r.id}
            className={cn("stat-card !p-4 flex flex-col gap-3 transition-opacity", !r.active && "opacity-60")}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 items-start gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <RewardTypeIcon type={r.reward_type} className="h-4.5 w-4.5" />
                </div>
                <div className="min-w-0">
                  <p className="break-words font-semibold leading-tight">{r.name}</p>
                  <p className="text-xs text-muted-foreground">{REWARD_TYPE_LABELS[r.reward_type]}</p>
                </div>
              </div>
              <label className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                <Switch
                  checked={r.active}
                  disabled={toggle.isPending && toggle.variables?.id === r.id}
                  onCheckedChange={() => toggle.mutate(r)}
                  aria-label={r.active ? "Pausar prêmio" : "Ativar prêmio"}
                />
                {r.active ? "Ativo" : "Pausado"}
              </label>
            </div>

            {r.description && <p className="text-sm text-muted-foreground">{r.description}</p>}

            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="secondary">{benefitLabel(r)}</Badge>
              {r.service_name && <Badge variant="outline">{r.service_name}</Badge>}
              <Badge variant="outline">{pointsLabel(r.points_required)}</Badge>
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted/40 p-2 text-center text-xs">
              <div>
                <p className="text-base font-semibold">{r.available_grants}</p>
                <p className="text-muted-foreground">disponíveis</p>
              </div>
              <div>
                <p className="text-base font-semibold">{r.redeemed_grants}</p>
                <p className="text-muted-foreground">resgatados</p>
              </div>
            </div>

            <div className="mt-auto flex items-center gap-2">
              <Button size="sm" className="flex-1" disabled={!r.active} onClick={() => onAssign(r)}>
                Atribuir a cliente
              </Button>
              <Button size="icon" variant="outline" aria-label={`Editar ${r.name}`} onClick={() => onEdit(r)}>
                <Pencil className="h-4 w-4" />
              </Button>
              <Button size="icon" variant="outline" aria-label={`Excluir ${r.name}`} onClick={() => setDeleteTarget(r)}>
                <Trash2 className="h-4 w-4 text-destructive" />
              </Button>
            </div>
          </div>
        ))}
      </div>

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Excluir este prêmio?"
        description={`"${deleteTarget?.name ?? ""}" sai do catálogo. Os prêmios já atribuídos a clientes e o histórico são preservados.`}
        confirmLabel="Excluir prêmio"
        cancelLabel="Voltar"
        onConfirm={async () => {
          if (deleteTarget) await remove.mutateAsync(deleteTarget.id).catch(() => undefined);
        }}
      />
    </>
  );
}

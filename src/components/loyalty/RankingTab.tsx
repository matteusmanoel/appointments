import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Award, Medal, Search } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EntityFormDialog } from "@/components/shared/EntityFormDialog";
import {
  clientsApi,
  loyaltyApi,
  type LoyaltyRankingEntry,
  type LoyaltyReward,
  type LoyaltyServiceReward,
} from "@/lib/api";
import { toastError, toastSuccess } from "@/lib/toast-helpers";
import { cn } from "@/lib/utils";
import { affordableRewards, matchesSearch, nextReward } from "./rewardUtils";

const MEDAL_COLORS = ["text-yellow-500", "text-slate-400", "text-amber-700"];

interface Props {
  rewards: LoyaltyReward[];
  onGrantToClient: (clientId: string) => void;
}

export function RankingTab({ rewards, onGrantToClient }: Props) {
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [redeemService, setRedeemService] = useState<LoyaltyServiceReward | null>(null);
  const [selectedClientId, setSelectedClientId] = useState("");

  const { data: ranking = [], isLoading: rankingLoading } = useQuery({
    queryKey: ["loyalty", "ranking"],
    queryFn: () => loyaltyApi.ranking(100),
  });
  const { data: serviceRewards = [], isLoading: serviceRewardsLoading } = useQuery({
    queryKey: ["loyalty", "service-rewards"],
    queryFn: () => loyaltyApi.serviceRewards(),
  });
  const { data: redemptions = [], isLoading: redemptionsLoading } = useQuery({
    queryKey: ["loyalty", "redemptions"],
    queryFn: () => loyaltyApi.redemptions(30),
  });
  const { data: clients = [] } = useQuery({
    queryKey: ["clients"],
    queryFn: () => clientsApi.list(),
    enabled: !!redeemService,
  });

  const rows = useMemo(
    () =>
      ranking
        .map((c, i) => ({ client: c, position: i + 1 }))
        .filter(({ client }) => matchesSearch(query, client.name, client.phone)),
    [ranking, query],
  );

  const eligible = redeemService
    ? clients.filter((c) => (c.loyalty_points ?? 0) >= redeemService.points_to_redeem)
    : [];

  const redeem = useMutation({ mutationFn: loyaltyApi.redeem });

  const closeRedeem = () => {
    setRedeemService(null);
    setSelectedClientId("");
  };

  const confirmRedeem = async () => {
    if (!redeemService || !selectedClientId) return;
    try {
      await redeem.mutateAsync({ client_id: selectedClientId, service_id: redeemService.id });
      toastSuccess("Resgate realizado. Pontos debitados do cliente.");
      queryClient.invalidateQueries({ queryKey: ["loyalty"] });
      queryClient.invalidateQueries({ queryKey: ["clients"] });
      closeRedeem();
    } catch (e) {
      toastError("Não foi possível resgatar.", e);
    }
  };

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <Award className="h-5 w-5 text-accent" />
          Ranking de pontos
        </h2>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar cliente por nome ou telefone"
            className="pl-9"
            aria-label="Buscar no ranking"
          />
        </div>
        {rankingLoading ? (
          <div className="space-y-2">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-16 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<Award className="h-8 w-8" />}
            title={query ? "Nenhum cliente encontrado" : "Ainda não há clientes com pontos"}
            description={query ? "Tente outro nome ou telefone." : "Os pontos aparecem aqui conforme os serviços são concluídos."}
          />
        ) : (
          <div className="space-y-2">
            {rows.map(({ client, position }) => (
              <RankingRow
                key={client.id}
                client={client}
                position={position}
                rewards={rewards}
                onGrant={() => onGrantToClient(client.id)}
              />
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Resgate direto de serviços</h2>
        {serviceRewardsLoading ? (
          <Skeleton className="h-16 w-full" />
        ) : serviceRewards.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nenhum serviço está disponível para resgate por pontos. Em Serviços, defina os “Pontos para resgatar”.
          </p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {serviceRewards.map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-3 rounded-lg border bg-muted/20 p-3">
                <div className="min-w-0">
                  <p className="truncate font-medium">{s.name}</p>
                  <p className="text-xs text-muted-foreground">{s.points_to_redeem} pts</p>
                </div>
                <Button size="sm" variant="outline" onClick={() => setRedeemService(s)}>
                  Resgatar
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Resgates recentes de serviços</h2>
        {redemptionsLoading ? (
          <Skeleton className="h-16 w-full" />
        ) : redemptions.length === 0 ? (
          <p className="text-sm text-muted-foreground">Os resgates de serviços por pontos aparecerão aqui.</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {redemptions.map((row) => (
              <div key={row.id} className="space-y-0.5 rounded-lg border bg-muted/20 p-3">
                <p className="font-medium">{row.client_name}</p>
                <p className="text-sm text-muted-foreground">
                  {row.service_name} · {row.points_spent} pts
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatDistanceToNow(new Date(row.redeemed_at), { addSuffix: true, locale: ptBR })}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      <EntityFormDialog
        open={!!redeemService}
        onOpenChange={(o) => !o && closeRedeem()}
        title="Resgatar serviço com pontos"
        description={
          redeemService
            ? `${redeemService.name} custa ${redeemService.points_to_redeem} pontos. Escolha o cliente para debitar.`
            : undefined
        }
        footer={
          <>
            <Button variant="outline" onClick={closeRedeem} disabled={redeem.isPending}>
              Cancelar
            </Button>
            <Button onClick={confirmRedeem} disabled={!selectedClientId || redeem.isPending}>
              {redeem.isPending ? "Resgatando…" : "Confirmar resgate"}
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <Label>Cliente</Label>
          <Select value={selectedClientId} onValueChange={setSelectedClientId}>
            <SelectTrigger aria-label="Cliente">
              <SelectValue placeholder="Selecione o cliente" />
            </SelectTrigger>
            <SelectContent>
              {eligible.length === 0 ? (
                <div className="px-2 py-1.5 text-sm text-muted-foreground">Nenhum cliente com pontos suficientes</div>
              ) : (
                eligible.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name} — {c.loyalty_points} pts
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
        </div>
      </EntityFormDialog>
    </div>
  );
}

function RankingRow({
  client,
  position,
  rewards,
  onGrant,
}: {
  client: LoyaltyRankingEntry;
  position: number;
  rewards: LoyaltyReward[];
  onGrant: () => void;
}) {
  const affordable = affordableRewards(client.loyalty_points, rewards).length;
  const next = nextReward(client.loyalty_points, rewards);
  return (
    <div className="flex items-center gap-3 rounded-lg border bg-card p-3">
      <div className="flex w-8 shrink-0 justify-center text-sm font-semibold text-muted-foreground">
        {position <= 3 ? (
          <Medal className={cn("h-6 w-6", MEDAL_COLORS[position - 1])} aria-label={`${position}º lugar`} />
        ) : (
          `${position}º`
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{client.name}</p>
        <p className="truncate text-xs text-muted-foreground">{client.phone}</p>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          {affordable > 0 && (
            <Badge className="bg-success/10 text-success hover:bg-success/10">
              {affordable === 1 ? "1 prêmio ao alcance" : `${affordable} prêmios ao alcance`}
            </Badge>
          )}
          {next && (
            <span className="text-xs text-muted-foreground">
              Faltam {(next.points_required ?? 0) - client.loyalty_points} pts para “{next.name}”
            </span>
          )}
        </div>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1.5">
        <span className="text-sm font-semibold">{client.loyalty_points} pts</span>
        <Button size="sm" variant="outline" onClick={onGrant}>
          Premiar
        </Button>
      </div>
    </div>
  );
}

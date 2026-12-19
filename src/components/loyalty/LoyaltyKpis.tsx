import { CheckCircle2, Gift, Trophy, Users } from "lucide-react";
import { StatCard } from "@/components/dashboard/StatCard";
import { Skeleton } from "@/components/ui/skeleton";
import type { LoyaltyStats } from "@/lib/api";

export function LoyaltyKpis({ stats, loading }: { stats?: LoyaltyStats; loading: boolean }) {
  return (
    <div className="mb-6 grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4 lg:gap-6">
      {loading || !stats ? (
        <>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-[120px] rounded-lg" />
          ))}
        </>
      ) : (
        <>
          <StatCard
            title="Prêmios ativos"
            value={stats.active_rewards_count}
            subtitle={`de ${stats.total_rewards_count} no catálogo`}
            icon={<Trophy className="h-6 w-6" />}
          />
          <StatCard
            title="Prêmios disponíveis"
            value={stats.available_grants_count}
            subtitle="Aguardando resgate"
            icon={<Gift className="h-6 w-6" />}
            variant="accent"
          />
          <StatCard
            title="Resgates no mês"
            value={stats.redemptions_this_month}
            subtitle={`${stats.redeemed_grants_this_month} prêmios · ${stats.service_redemptions_this_month} serviços`}
            icon={<CheckCircle2 className="h-6 w-6" />}
            variant="success"
          />
          <StatCard
            title="Clientes com pontos"
            value={stats.clients_with_points}
            subtitle={`+${stats.points_distributed_this_month} pts distribuídos no mês`}
            icon={<Users className="h-6 w-6" />}
          />
        </>
      )}
    </div>
  );
}

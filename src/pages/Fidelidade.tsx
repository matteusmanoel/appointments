import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Gift, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { loyaltyApi, type LoyaltyReward } from "@/lib/api";
import { useMobilePageTitle } from "@/components/layout/mobile-page-title";
import { LoyaltyKpis } from "@/components/loyalty/LoyaltyKpis";
import { GrantsTab } from "@/components/loyalty/GrantsTab";
import { CatalogTab } from "@/components/loyalty/CatalogTab";
import { RankingTab } from "@/components/loyalty/RankingTab";
import { RewardFormDialog, type RewardPrefill } from "@/components/loyalty/RewardFormDialog";
import { GrantRewardDialog } from "@/components/loyalty/GrantRewardDialog";

export default function Fidelidade() {
  useMobilePageTitle("Fidelidade");
  const [tab, setTab] = useState("grants");

  const [rewardForm, setRewardForm] = useState<{
    open: boolean;
    reward: LoyaltyReward | null;
    prefill: RewardPrefill | null;
  }>({ open: false, reward: null, prefill: null });
  const [grantDialog, setGrantDialog] = useState<{
    open: boolean;
    clientId: string | null;
    reward: LoyaltyReward | null;
  }>({ open: false, clientId: null, reward: null });

  const { data: stats, isLoading: statsLoading } = useQuery({
    queryKey: ["loyalty", "stats"],
    queryFn: () => loyaltyApi.stats(),
  });
  const { data: rewards = [], isLoading: rewardsLoading } = useQuery({
    queryKey: ["loyalty", "rewards"],
    queryFn: () => loyaltyApi.rewards(),
  });
  const { data: grants = [], isLoading: grantsLoading } = useQuery({
    queryKey: ["loyalty", "grants"],
    queryFn: () => loyaltyApi.grants({ limit: 200 }),
  });

  const openGrant = (clientId: string | null = null, reward: LoyaltyReward | null = null) =>
    setGrantDialog({ open: true, clientId, reward });
  const openRewardForm = (reward: LoyaltyReward | null = null, prefill: RewardPrefill | null = null) =>
    setRewardForm({ open: true, reward, prefill });

  return (
    <>
      <div className="animate-fade-in">
        <div className="page-header max-md:hidden">
          <h1 className="page-title">Programa de Fidelidade</h1>
          <p className="page-subtitle">Pontos, prêmios e resgates para seus clientes fiéis</p>
        </div>

        <div className="mb-6 flex flex-col gap-2 sm:flex-row sm:justify-end max-md:-mt-2">
          <Button variant="outline" onClick={() => openRewardForm()} className="max-sm:min-h-11">
            <Plus className="mr-1.5 h-4 w-4" />
            Novo prêmio
          </Button>
          <Button onClick={() => openGrant()} className="max-sm:min-h-11">
            <Gift className="mr-1.5 h-4 w-4" />
            Atribuir prêmio
          </Button>
        </div>

        <LoyaltyKpis stats={stats} loading={statsLoading} />

        <Tabs value={tab} onValueChange={setTab}>
          <div className="-mx-1 overflow-x-auto px-1 pb-1 scrollbar-thin">
            <TabsList className="w-max min-w-full justify-start sm:w-auto sm:min-w-0">
              <TabsTrigger value="grants">Prêmios atribuídos</TabsTrigger>
              <TabsTrigger value="catalog">Catálogo de prêmios</TabsTrigger>
              <TabsTrigger value="ranking">Ranking &amp; Pontos</TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="grants" className="mt-4">
            <GrantsTab grants={grants} loading={grantsLoading} onAssign={() => openGrant()} />
          </TabsContent>
          <TabsContent value="catalog" className="mt-4">
            <CatalogTab
              rewards={rewards}
              loading={rewardsLoading}
              onCreate={(prefill) => openRewardForm(null, prefill ?? null)}
              onEdit={(r) => openRewardForm(r)}
              onAssign={(r) => openGrant(null, r)}
            />
          </TabsContent>
          <TabsContent value="ranking" className="mt-4">
            <RankingTab rewards={rewards} onGrantToClient={(id) => openGrant(id)} />
          </TabsContent>
        </Tabs>
      </div>

      <RewardFormDialog
        open={rewardForm.open}
        onOpenChange={(open) => setRewardForm((s) => ({ ...s, open }))}
        reward={rewardForm.reward}
        prefill={rewardForm.prefill}
      />
      <GrantRewardDialog
        open={grantDialog.open}
        onOpenChange={(open) => setGrantDialog((s) => ({ ...s, open }))}
        clientId={grantDialog.clientId}
        reward={grantDialog.reward}
        onGranted={() => setTab("grants")}
        onCreateReward={() => openRewardForm()}
      />
    </>
  );
}

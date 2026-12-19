import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { EntityFormDialog } from "@/components/shared/EntityFormDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import {
  clientsApi,
  loyaltyApi,
  servicesApi,
  type LoyaltyReward,
  type LoyaltyRewardType,
} from "@/lib/api";
import { toastError, toastSuccess } from "@/lib/toast-helpers";
import { cn } from "@/lib/utils";
import { ClientPicker } from "./ClientPicker";
import { RewardTypeSelector } from "./RewardTypeSelector";
import { RewardBenefitFields } from "./RewardBenefitFields";
import {
  NOTE_CHIPS,
  benefitSummary,
  computeExpiresAt,
  pointsLabel,
  toDateInputValue,
  type ValidityPreset,
} from "./rewardUtils";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Cliente já escolhido (ex.: vindo do ranking). */
  clientId?: string | null;
  /** Prêmio do catálogo já escolhido. */
  reward?: LoyaltyReward | null;
  onGranted?: () => void;
  onCreateReward?: () => void;
}

const VALIDITY_OPTIONS: Array<{ value: ValidityPreset; label: string }> = [
  { value: "none", label: "Sem validade" },
  { value: "15", label: "15 dias" },
  { value: "30", label: "30 dias" },
  { value: "60", label: "60 dias" },
  { value: "custom", label: "Personalizada" },
];

export function GrantRewardDialog({ open, onOpenChange, clientId, reward, onGranted, onCreateReward }: Props) {
  const queryClient = useQueryClient();
  const [pickedClient, setPickedClient] = useState("");
  const [mode, setMode] = useState<"catalog" | "custom">("catalog");
  const [rewardId, setRewardId] = useState("");
  const [customName, setCustomName] = useState("");
  const [customType, setCustomType] = useState<LoyaltyRewardType>("custom");
  const [customDiscount, setCustomDiscount] = useState("");
  const [customServiceId, setCustomServiceId] = useState("");
  const [deduct, setDeduct] = useState(false);
  const [validity, setValidity] = useState<ValidityPreset>("none");
  const [customDate, setCustomDate] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);

  const { data: clients = [], isLoading: clientsLoading } = useQuery({
    queryKey: ["clients"],
    queryFn: () => clientsApi.list(),
    enabled: open,
  });
  const { data: activeRewards = [], isLoading: rewardsLoading } = useQuery({
    queryKey: ["loyalty", "rewards", "active"],
    queryFn: () => loyaltyApi.rewards({ active: true }),
    enabled: open,
  });
  const { data: services = [] } = useQuery({
    queryKey: ["services"],
    queryFn: () => servicesApi.list(),
    enabled: open,
  });
  const serviceOptions = useMemo(
    () => services.filter((s) => s.is_active !== false).map((s) => ({ id: s.id, name: s.name })),
    [services],
  );

  useEffect(() => {
    if (!open) return;
    setPickedClient(clientId ?? "");
    setMode("catalog");
    setRewardId(reward?.id ?? "");
    setCustomName("");
    setCustomType("custom");
    setCustomDiscount("");
    setCustomServiceId("");
    setDeduct(false);
    setValidity("none");
    setCustomDate("");
    setNotes("");
    setError(null);
  }, [open, clientId, reward]);

  const hasCatalog = activeRewards.length > 0 || !!reward;
  const effectiveMode = !rewardsLoading && !hasCatalog ? "custom" : mode;
  const catalogList = useMemo(
    () => (reward && !activeRewards.some((r) => r.id === reward.id) ? [reward, ...activeRewards] : activeRewards),
    [activeRewards, reward],
  );
  const selectedReward = catalogList.find((r) => r.id === rewardId) ?? null;
  const client = clients.find((c) => c.id === pickedClient);
  const balance = client?.loyalty_points ?? 0;
  const cost = selectedReward?.points_required ?? 0;
  const canDebit = effectiveMode === "catalog" && cost > 0;
  const debiting = canDebit && deduct;
  const insufficient = debiting && balance < cost;

  const mutation = useMutation({ mutationFn: loyaltyApi.createGrant });

  const validate = (): string | null => {
    if (!pickedClient) return "Selecione o cliente.";
    if (effectiveMode === "catalog") {
      if (!selectedReward) return "Selecione o prêmio do catálogo.";
      if (insufficient) return `Pontos insuficientes: o cliente tem ${balance} pts e o prêmio custa ${cost} pts.`;
    } else {
      if (!customName.trim()) return "Informe o nome do prêmio.";
      if (customType === "discount_percent" || customType === "discount_fixed") {
        const v = Number(customDiscount.replace(",", "."));
        if (!customDiscount.trim() || !Number.isFinite(v)) return "Informe o valor do desconto.";
        if (customType === "discount_percent" && (v < 1 || v > 100)) return "O desconto deve ficar entre 1% e 100%.";
        if (v <= 0) return "O valor do desconto deve ser maior que zero.";
      }
    }
    if (validity === "custom" && !customDate) return "Escolha a data de validade.";
    return null;
  };

  const handleSubmit = async () => {
    const msg = validate();
    setError(msg);
    if (msg) return;
    const base = {
      client_id: pickedClient,
      notes: notes.trim() || null,
      expires_at: computeExpiresAt(validity, customDate),
    };
    try {
      if (effectiveMode === "catalog" && selectedReward) {
        await mutation.mutateAsync({ ...base, reward_id: selectedReward.id, deduct_points: debiting });
      } else {
        const isDiscount = customType === "discount_percent" || customType === "discount_fixed";
        await mutation.mutateAsync({
          ...base,
          reward_name: customName.trim(),
          reward_type: customType,
          discount_value: isDiscount ? Number(customDiscount.replace(",", ".")) : null,
          service_id: customType === "service_free" && customServiceId ? customServiceId : null,
        });
      }
      toastSuccess(`Prêmio atribuído a ${client?.name ?? "cliente"}`);
      queryClient.invalidateQueries({ queryKey: ["loyalty"] });
      queryClient.invalidateQueries({ queryKey: ["clients"] });
      onOpenChange(false);
      onGranted?.();
    } catch (err) {
      toastError("Não foi possível atribuir o prêmio.", err);
    }
  };

  const today = toDateInputValue(new Date());

  return (
    <EntityFormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Atribuir prêmio"
      description="Escolha o cliente e o prêmio. Ele ficará disponível até ser marcado como resgatado."
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={mutation.isPending}>
            Cancelar
          </Button>
          <Button type="button" onClick={handleSubmit} disabled={mutation.isPending || insufficient}>
            {mutation.isPending ? "Atribuindo…" : "Atribuir prêmio"}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="space-y-2">
          <Label>Cliente</Label>
          <ClientPicker clients={clients} value={pickedClient} onChange={setPickedClient} loading={clientsLoading} />
        </div>

        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1" role="tablist" aria-label="Origem do prêmio">
            {(["catalog", "custom"] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={effectiveMode === m}
                disabled={m === "catalog" && !hasCatalog}
                onClick={() => setMode(m)}
                className={cn(
                  "rounded-md px-2 py-1.5 text-sm font-medium transition-colors disabled:opacity-50",
                  effectiveMode === m ? "bg-background shadow-sm" : "text-muted-foreground",
                )}
              >
                {m === "catalog" ? "Prêmio do catálogo" : "Prêmio personalizado"}
              </button>
            ))}
          </div>

          {effectiveMode === "catalog" ? (
            <div className="max-h-56 space-y-2 overflow-y-auto scrollbar-thin" role="radiogroup" aria-label="Prêmios do catálogo">
              {catalogList.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  role="radio"
                  aria-checked={rewardId === r.id}
                  onClick={() => setRewardId(r.id)}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 rounded-lg border p-3 text-left transition-colors",
                    rewardId === r.id ? "border-primary bg-primary/10" : "hover:bg-muted/50",
                  )}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{r.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{benefitSummary(r)}</span>
                  </span>
                  <Badge variant="outline" className="shrink-0 text-xs">
                    {r.points_required ? pointsLabel(r.points_required) : "Cortesia"}
                  </Badge>
                </button>
              ))}
            </div>
          ) : (
            <div className="space-y-4">
              {!hasCatalog && !rewardsLoading && (
                <p className="text-xs text-muted-foreground">
                  Você ainda não tem prêmios no catálogo.{" "}
                  {onCreateReward && (
                    <button
                      type="button"
                      className="font-medium text-primary underline"
                      onClick={() => {
                        onOpenChange(false);
                        onCreateReward();
                      }}
                    >
                      Criar um prêmio
                    </button>
                  )}
                </p>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="grant-name">Nome do prêmio</Label>
                <Input
                  id="grant-name"
                  value={customName}
                  maxLength={120}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="Ex.: Corte grátis de aniversário"
                />
              </div>
              <RewardTypeSelector value={customType} onChange={setCustomType} />
              <RewardBenefitFields
                idPrefix="grant"
                type={customType}
                discountValue={customDiscount}
                onDiscountValueChange={setCustomDiscount}
                serviceId={customServiceId}
                onServiceIdChange={setCustomServiceId}
                services={serviceOptions}
              />
            </div>
          )}
        </div>

        {/* Reserva o espaço do débito de pontos para evitar saltos de layout. */}
        {effectiveMode === "catalog" && (
          <div className="min-h-[4.5rem] rounded-lg border p-3">
            {canDebit ? (
              <>
                <div className="flex items-center justify-between gap-3">
                  <Label htmlFor="grant-deduct" className="text-sm">
                    Debitar {cost} pontos do cliente
                  </Label>
                  <Switch id="grant-deduct" checked={deduct} onCheckedChange={setDeduct} disabled={!pickedClient} />
                </div>
                {debiting && (
                  <p className={cn("mt-2 text-xs", insufficient ? "text-destructive" : "text-muted-foreground")}>
                    {insufficient
                      ? `Pontos insuficientes: o cliente tem ${balance} pts e o prêmio custa ${cost} pts.`
                      : `Saldo atual: ${balance} pts → saldo após: ${balance - cost} pts`}
                  </p>
                )}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                {selectedReward ? "Este prêmio é cortesia: nenhum ponto será debitado." : "Selecione um prêmio para ver o custo em pontos."}
              </p>
            )}
          </div>
        )}

        <div className="space-y-2">
          <Label>Validade</Label>
          <div className="flex flex-wrap gap-2">
            {VALIDITY_OPTIONS.map((o) => (
              <Button
                key={o.value}
                type="button"
                size="sm"
                variant={validity === o.value ? "default" : "outline"}
                className="h-8 rounded-full text-xs"
                onClick={() => setValidity(o.value)}
              >
                {o.label}
              </Button>
            ))}
          </div>
          <div className="min-h-10">
            {validity === "custom" && (
              <Input
                type="date"
                min={today}
                value={customDate}
                onChange={(e) => setCustomDate(e.target.value)}
                aria-label="Data de validade"
              />
            )}
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="grant-notes">Observação (opcional)</Label>
          <Input id="grant-notes" maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ex.: Aniversário" />
          <div className="flex flex-wrap gap-2">
            {NOTE_CHIPS.map((c) => (
              <Button
                key={c}
                type="button"
                size="sm"
                variant="outline"
                className="h-7 rounded-full text-xs"
                onClick={() => setNotes(c)}
              >
                {c}
              </Button>
            ))}
          </div>
        </div>

        {error && !insufficient && <p className="text-sm text-destructive">{error}</p>}
      </div>
    </EntityFormDialog>
  );
}

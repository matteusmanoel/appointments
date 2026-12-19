import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { EntityFormDialog } from "@/components/shared/EntityFormDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { loyaltyApi, servicesApi, type LoyaltyReward, type LoyaltyRewardPayload, type LoyaltyRewardType } from "@/lib/api";
import { toastError, toastSuccess } from "@/lib/toast-helpers";
import { RewardTypeSelector } from "./RewardTypeSelector";
import { RewardBenefitFields } from "./RewardBenefitFields";
import { REWARD_TEMPLATES } from "./rewardUtils";

export type RewardPrefill = {
  name?: string;
  reward_type?: LoyaltyRewardType;
  discount_value?: number;
};

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Prêmio em edição; null/undefined para criar. */
  reward?: LoyaltyReward | null;
  prefill?: RewardPrefill | null;
}

type Errors = Partial<Record<"name" | "points" | "discount", string>>;

export function RewardFormDialog({ open, onOpenChange, reward, prefill }: Props) {
  const queryClient = useQueryClient();
  const isEdit = !!reward;
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [type, setType] = useState<LoyaltyRewardType>("service_free");
  const [serviceId, setServiceId] = useState("");
  const [discountValue, setDiscountValue] = useState("");
  const [points, setPoints] = useState("");
  const [active, setActive] = useState(true);
  const [errors, setErrors] = useState<Errors>({});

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
    setErrors({});
    if (reward) {
      setName(reward.name);
      setDescription(reward.description ?? "");
      setType(reward.reward_type);
      setServiceId(reward.service_id ?? "");
      setDiscountValue(reward.discount_value != null ? String(reward.discount_value) : "");
      setPoints(reward.points_required != null ? String(reward.points_required) : "");
      setActive(reward.active);
    } else {
      setName(prefill?.name ?? "");
      setDescription("");
      setType(prefill?.reward_type ?? "service_free");
      setServiceId("");
      setDiscountValue(prefill?.discount_value != null ? String(prefill.discount_value) : "");
      setPoints("");
      setActive(true);
    }
  }, [open, reward, prefill]);

  const needsDiscount = type === "discount_percent" || type === "discount_fixed";

  const validate = (): Errors => {
    const e: Errors = {};
    const trimmed = name.trim();
    if (!trimmed) e.name = "Informe o nome do prêmio.";
    else if (trimmed.length > 120) e.name = "O nome pode ter no máximo 120 caracteres.";
    if (points.trim() !== "") {
      const p = Number(points);
      if (!Number.isInteger(p) || p < 0) e.points = "Use um número inteiro de pontos (0 ou mais).";
    }
    if (needsDiscount) {
      const v = Number(discountValue.replace(",", "."));
      if (!discountValue.trim() || !Number.isFinite(v)) e.discount = "Informe o valor do desconto.";
      else if (type === "discount_percent" && (v < 1 || v > 100)) e.discount = "O desconto deve ficar entre 1% e 100%.";
      else if (type === "discount_fixed" && v <= 0) e.discount = "O valor do desconto deve ser maior que zero.";
    }
    return e;
  };

  const mutation = useMutation({
    mutationFn: async (body: LoyaltyRewardPayload) =>
      reward ? loyaltyApi.updateReward(reward.id, body) : loyaltyApi.createReward(body),
  });

  const handleSubmit = async () => {
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length > 0) return;

    const full: LoyaltyRewardPayload = {
      name: name.trim(),
      description: description.trim() || null,
      points_required: points.trim() === "" ? null : Number(points),
      reward_type: type,
      discount_value: needsDiscount ? Number(discountValue.replace(",", ".")) : null,
      service_id: type === "service_free" && serviceId ? serviceId : null,
      active,
    };
    let body: LoyaltyRewardPayload = full;
    if (reward) {
      const original: LoyaltyRewardPayload = {
        name: reward.name,
        description: reward.description,
        points_required: reward.points_required,
        reward_type: reward.reward_type,
        discount_value: reward.discount_value,
        service_id: reward.service_id,
        active: reward.active,
      };
      body = Object.fromEntries(
        Object.entries(full).filter(([k, v]) => v !== original[k as keyof LoyaltyRewardPayload]),
      ) as LoyaltyRewardPayload;
      if (Object.keys(body).length === 0) {
        onOpenChange(false);
        return;
      }
    }
    try {
      await mutation.mutateAsync(body);
      toastSuccess(isEdit ? "Prêmio atualizado." : "Prêmio criado no catálogo.");
      queryClient.invalidateQueries({ queryKey: ["loyalty"] });
      onOpenChange(false);
    } catch (err) {
      toastError(isEdit ? "Não foi possível atualizar o prêmio." : "Não foi possível criar o prêmio.", err);
    }
  };

  return (
    <EntityFormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? "Editar prêmio" : "Novo prêmio"}
      description="Monte o catálogo de prêmios que você pode oferecer aos clientes."
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={mutation.isPending}>
            Cancelar
          </Button>
          <Button type="button" onClick={handleSubmit} disabled={mutation.isPending}>
            {mutation.isPending ? "Salvando…" : isEdit ? "Salvar alterações" : "Criar prêmio"}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {!isEdit && (
          <div className="space-y-2">
            <Label>Modelos rápidos</Label>
            <div className="flex flex-wrap gap-2">
              {REWARD_TEMPLATES.map((t) => (
                <Button
                  key={t.label}
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 rounded-full text-xs"
                  onClick={() => {
                    setName(t.name);
                    setType(t.reward_type);
                    setDiscountValue(t.discount_value != null ? String(t.discount_value) : "");
                    setServiceId("");
                    setErrors({});
                  }}
                >
                  {t.label}
                </Button>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="reward-name">Nome do prêmio</Label>
          <Input
            id="reward-name"
            value={name}
            maxLength={120}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ex.: Corte grátis"
          />
          {errors.name && <p className="text-xs text-destructive">{errors.name}</p>}
        </div>

        <div className="space-y-2">
          <Label>Tipo de prêmio</Label>
          <RewardTypeSelector value={type} onChange={setType} />
        </div>

        <RewardBenefitFields
          idPrefix="reward"
          type={type}
          discountValue={discountValue}
          onDiscountValueChange={setDiscountValue}
          serviceId={serviceId}
          onServiceIdChange={setServiceId}
          services={serviceOptions}
          error={errors.discount}
        />

        <div className="space-y-1.5">
          <Label htmlFor="reward-points">Pontos necessários (opcional)</Label>
          <Input
            id="reward-points"
            type="number"
            inputMode="numeric"
            min={0}
            step={1}
            value={points}
            onChange={(e) => setPoints(e.target.value)}
            placeholder="Ex.: 100"
          />
          <p className="text-xs text-muted-foreground">Deixe vazio para prêmio apenas manual/cortesia.</p>
          {errors.points && <p className="text-xs text-destructive">{errors.points}</p>}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="reward-description">Descrição (opcional)</Label>
          <Textarea
            id="reward-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
            placeholder="Regras ou detalhes do prêmio"
          />
        </div>

        <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
          <div>
            <Label htmlFor="reward-active" className="text-sm">
              Prêmio ativo
            </Label>
            <p className="text-xs text-muted-foreground">Prêmios pausados não aparecem para atribuição.</p>
          </div>
          <Switch id="reward-active" checked={active} onCheckedChange={setActive} />
        </div>
      </div>
    </EntityFormDialog>
  );
}

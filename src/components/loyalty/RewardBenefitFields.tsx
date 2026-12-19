import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { LoyaltyRewardType } from "@/lib/api";

export type ServiceOption = { id: string; name: string };

interface Props {
  idPrefix: string;
  type: LoyaltyRewardType;
  discountValue: string;
  onDiscountValueChange: (v: string) => void;
  serviceId: string;
  onServiceIdChange: (v: string) => void;
  services: ServiceOption[];
  error?: string;
}

const NO_SERVICE = "__none__";

/**
 * Campos condicionais do benefício. Reserva altura mínima para o tipo "custom" não
 * causar saltos de layout ao trocar de tipo.
 */
export function RewardBenefitFields({
  idPrefix,
  type,
  discountValue,
  onDiscountValueChange,
  serviceId,
  onServiceIdChange,
  services,
  error,
}: Props) {
  const isDiscount = type === "discount_percent" || type === "discount_fixed";
  return (
    <div className="min-h-[4.75rem] space-y-1.5">
      {type === "service_free" && (
        <>
          <Label htmlFor={`${idPrefix}-service`}>Serviço (opcional, recomendado)</Label>
          <Select
            value={serviceId || NO_SERVICE}
            onValueChange={(v) => onServiceIdChange(v === NO_SERVICE ? "" : v)}
          >
            <SelectTrigger id={`${idPrefix}-service`}>
              <SelectValue placeholder="Selecione o serviço" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_SERVICE}>Nenhum serviço específico</SelectItem>
              {services.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </>
      )}
      {isDiscount && (
        <>
          <Label htmlFor={`${idPrefix}-discount`}>
            {type === "discount_percent" ? "Desconto (1 a 100%)" : "Valor do desconto (R$)"}
          </Label>
          <div className="relative">
            {type === "discount_fixed" && (
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                R$
              </span>
            )}
            <Input
              id={`${idPrefix}-discount`}
              type="number"
              inputMode="decimal"
              min={type === "discount_percent" ? 1 : 0.01}
              max={type === "discount_percent" ? 100 : undefined}
              step={type === "discount_percent" ? 1 : 0.01}
              value={discountValue}
              onChange={(e) => onDiscountValueChange(e.target.value)}
              className={type === "discount_fixed" ? "pl-10" : "pr-8"}
              placeholder={type === "discount_percent" ? "20" : "15,00"}
            />
            {type === "discount_percent" && (
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                %
              </span>
            )}
          </div>
        </>
      )}
      {type === "custom" && (
        <p className="text-sm text-muted-foreground">
          Prêmio livre: descreva o benefício no nome ou na descrição (ex.: brinde, pomada, bebida).
        </p>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

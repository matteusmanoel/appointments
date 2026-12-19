import { Gift, Percent, Scissors, Sparkles, DollarSign } from "lucide-react";
import { cn } from "@/lib/utils";
import type { LoyaltyRewardType } from "@/lib/api";
import { REWARD_TYPE_LABELS } from "./rewardUtils";

const ICONS: Record<LoyaltyRewardType, typeof Gift> = {
  service_free: Scissors,
  discount_percent: Percent,
  discount_fixed: DollarSign,
  custom: Sparkles,
};

const ORDER: LoyaltyRewardType[] = ["service_free", "discount_percent", "discount_fixed", "custom"];

export function RewardTypeIcon({ type, className }: { type: LoyaltyRewardType; className?: string }) {
  const Icon = ICONS[type] ?? Gift;
  return <Icon className={className} />;
}

interface Props {
  value: LoyaltyRewardType;
  onChange: (v: LoyaltyRewardType) => void;
  disabled?: boolean;
}

/** Seleção do tipo de prêmio em cards (2 colunas no mobile, 4 no desktop). */
export function RewardTypeSelector({ value, onChange, disabled }: Props) {
  return (
    <div role="radiogroup" aria-label="Tipo de prêmio" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {ORDER.map((t) => {
        const selected = value === t;
        return (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={disabled}
            onClick={() => onChange(t)}
            className={cn(
              "flex min-h-[4.25rem] flex-col items-center justify-center gap-1.5 rounded-lg border p-2 text-xs font-medium transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              selected
                ? "border-primary bg-primary/10 text-primary"
                : "border-border bg-background text-muted-foreground hover:bg-muted/50",
            )}
          >
            <RewardTypeIcon type={t} className="h-5 w-5" />
            {REWARD_TYPE_LABELS[t]}
          </button>
        );
      })}
    </div>
  );
}

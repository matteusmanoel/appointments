import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

interface StepChoiceCardProps {
  selected: boolean;
  onSelect: () => void;
  title: ReactNode;
  description?: ReactNode;
  /** Informação à direita (ex.: preço). */
  meta?: ReactNode;
  /** "radio" para escolha única, "checkbox" para múltipla. */
  mode?: "radio" | "checkbox";
  disabled?: boolean;
  className?: string;
}

/** Card tocável para escolhas nas etapas do StepFlowDialog (área de toque >= 56px). */
export function StepChoiceCard({
  selected,
  onSelect,
  title,
  description,
  meta,
  mode = "radio",
  disabled,
  className,
}: StepChoiceCardProps) {
  return (
    <button
      type="button"
      role={mode}
      aria-checked={selected}
      disabled={disabled}
      onClick={onSelect}
      className={cn(
        "flex min-h-14 w-full items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors touch-manipulation",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        selected ? "border-primary bg-primary/10" : "border-border bg-card hover:border-primary/50",
        disabled && "cursor-not-allowed opacity-50",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "flex h-5 w-5 shrink-0 items-center justify-center border",
          mode === "radio" ? "rounded-full" : "rounded-md",
          selected ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/50",
        )}
      >
        {selected && <Check className="h-3.5 w-3.5" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{title}</span>
        {description && <span className="block text-xs text-muted-foreground">{description}</span>}
      </span>
      {meta && <span className="shrink-0 text-sm font-semibold">{meta}</span>}
    </button>
  );
}

export type StepSummaryItem = { label: string; value: ReactNode; hidden?: boolean };

/** Resumo do que será salvo (última etapa). */
export function StepSummary({ items, title = "Resumo" }: { items: StepSummaryItem[]; title?: string }) {
  const visible = items.filter((i) => !i.hidden);
  return (
    <section aria-label={title} className="rounded-xl border bg-muted/30 p-4">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
      <dl className="divide-y divide-border/60">
        {visible.map((item) => (
          <div key={item.label} className="flex items-start justify-between gap-4 py-2 text-sm">
            <dt className="shrink-0 text-muted-foreground">{item.label}</dt>
            <dd className="min-w-0 break-words text-right font-medium">{item.value || "—"}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

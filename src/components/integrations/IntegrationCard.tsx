import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type IntegrationStatus = "connected" | "disconnected" | "attention";

const STATUS_STYLES: Record<IntegrationStatus, { label: string; className: string; dot: string }> = {
  connected: {
    label: "Conectado",
    className: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
    dot: "bg-emerald-500",
  },
  disconnected: {
    label: "Desconectado",
    className: "bg-muted text-muted-foreground",
    dot: "bg-muted-foreground/60",
  },
  attention: {
    label: "Atenção",
    className: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
    dot: "bg-amber-500",
  },
};

export function StatusPill({
  status,
  label,
  className,
}: {
  status: IntegrationStatus;
  label?: string;
  className?: string;
}) {
  const s = STATUS_STYLES[status];
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium",
        s.className,
        className
      )}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", s.dot)} aria-hidden />
      {label ?? s.label}
    </span>
  );
}

interface IntegrationCardProps {
  icon: ReactNode;
  name: string;
  summary: string;
  status: IntegrationStatus;
  statusLabel?: string;
  /** Uma única ação principal. */
  action: ReactNode;
  className?: string;
}

export function IntegrationCard({
  icon,
  name,
  summary,
  status,
  statusLabel,
  action,
  className,
}: IntegrationCardProps) {
  return (
    <section
      aria-label={name}
      className={cn("flex min-w-0 flex-col gap-3 rounded-xl border border-border/70 bg-card p-4", className)}
    >
      <div className="flex min-w-0 items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          {icon}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h2 className="truncate text-base font-semibold text-foreground">{name}</h2>
            <StatusPill status={status} label={statusLabel} />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{summary}</p>
        </div>
      </div>
      <div className="[&>button]:min-h-11 [&>button]:w-full sm:[&>button]:w-auto">{action}</div>
    </section>
  );
}

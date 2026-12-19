import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BellRing } from "lucide-react";
import { integrationsApi, reportsApi } from "@/lib/api";
import { EntityAvatar } from "@/components/EntityAvatar";
import { EmptyState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { InlineSkeletonRows, InlineSpinner } from "@/components/intelligence/shared";
import { cn } from "@/lib/utils";

export const NOTIFICATION_TYPE_GROUPS = {
  reminders: ["reminder_24h", "reminder_2h"],
  reengagement: ["reactivation", "followup_30d"],
} as const;

type TypeFilter = "all" | keyof typeof NOTIFICATION_TYPE_GROUPS;
type StatusFilter = "all" | "sent" | "failed" | "skipped" | "queued";

const TYPE_LABELS: Record<string, string> = {
  reminder_24h: "Lembrete 24h",
  reminder_2h: "Lembrete 2h",
  reactivation: "Reengajamento",
  followup_30d: "Reengajamento",
};

const STATUS_META: Record<string, { label: string; cls: string }> = {
  sent: { label: "Enviada", cls: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900 dark:text-emerald-300" },
  failed: { label: "Falhou", cls: "bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-300" },
  skipped: { label: "Ignorada", cls: "bg-muted text-muted-foreground" },
  queued: { label: "Na fila", cls: "bg-amber-100 text-amber-700 dark:bg-amber-900 dark:text-amber-300" },
};

function fmtDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function StatTile({ label, sent, failed, skipped }: { label: string; sent: number; failed: number; skipped: number }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums">{sent}</p>
      <p className="text-xs text-muted-foreground">enviadas</p>
      <dl className="mt-3 flex gap-4 text-xs">
        <div>
          <dt className="text-muted-foreground">Falhas</dt>
          <dd className={cn("font-semibold tabular-nums", failed > 0 && "text-destructive")}>{failed}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Ignoradas</dt>
          <dd className="font-semibold tabular-nums">{skipped}</dd>
        </div>
      </dl>
    </div>
  );
}

export function NotificationsReport() {
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const metrics = useQuery({
    queryKey: ["reports", "mvp-metrics"],
    queryFn: () => reportsApi.mvpMetrics(),
    staleTime: 60_000,
    retry: 1,
  });

  const types =
    typeFilter === "all"
      ? [...NOTIFICATION_TYPE_GROUPS.reminders, ...NOTIFICATION_TYPE_GROUPS.reengagement]
      : [...NOTIFICATION_TYPE_GROUPS[typeFilter]];

  const history = useQuery({
    queryKey: ["reports", "notifications", typeFilter, statusFilter],
    queryFn: () =>
      integrationsApi.listScheduledMessages({
        type: types,
        status: statusFilter === "all" ? undefined : statusFilter,
        limit: 100,
      }),
    staleTime: 30_000,
    retry: 1,
    placeholderData: (prev) => prev,
  });

  const rows = history.data ?? [];

  return (
    <div className="space-y-6" data-testid="notifications-report">
      <section aria-label="Resumo de notificações" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {metrics.isLoading && (
          <>
            <div className="h-28 animate-pulse rounded-xl bg-muted" />
            <div className="h-28 animate-pulse rounded-xl bg-muted" />
          </>
        )}
        {metrics.isError && (
          <p className="col-span-full text-sm text-muted-foreground">Não foi possível carregar o resumo.</p>
        )}
        {metrics.data && (
          <>
            <StatTile label="Lembretes" {...metrics.data.reminders} />
            <StatTile label="Reengajamento" {...metrics.data.followUps} />
          </>
        )}
      </section>

      <section className="space-y-3" aria-label="Histórico de notificações">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="notif-type">
              Tipo
            </label>
            <Select value={typeFilter} onValueChange={(v) => setTypeFilter(v as TypeFilter)}>
              <SelectTrigger id="notif-type" className="h-9 w-[170px]" aria-label="Tipo">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos</SelectItem>
                <SelectItem value="reminders">Lembretes</SelectItem>
                <SelectItem value="reengagement">Reengajamento</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="notif-status">
              Status
            </label>
            <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as StatusFilter)}>
              <SelectTrigger id="notif-status" className="h-9 w-[170px]" aria-label="Status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos</SelectItem>
                <SelectItem value="sent">Enviadas</SelectItem>
                <SelectItem value="failed">Falhas</SelectItem>
                <SelectItem value="skipped">Ignoradas</SelectItem>
                <SelectItem value="queued">Na fila</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <InlineSpinner active={history.isFetching && !history.isLoading} />
        </div>

        <div className="overflow-hidden rounded-xl border bg-card">
          {history.isLoading && <InlineSkeletonRows count={4} />}
          {history.isError && rows.length === 0 && (
            <EmptyState
              className="min-h-[10rem]"
              icon={<BellRing className="h-12 w-12" strokeWidth={1.5} />}
              title="Não foi possível carregar"
              description="O histórico de notificações não respondeu."
              action={
                <Button type="button" size="sm" variant="outline" onClick={() => history.refetch()}>
                  Tentar de novo
                </Button>
              }
            />
          )}
          {!history.isLoading && !history.isError && rows.length === 0 && (
            <EmptyState
              className="min-h-[10rem]"
              icon={<BellRing className="h-12 w-12" strokeWidth={1.5} />}
              title="Nenhuma notificação"
              description="Nada encontrado com estes filtros."
            />
          )}
          <ul className="divide-y">
            {rows.map((m) => {
              const status = STATUS_META[m.status] ?? { label: m.status, cls: "bg-muted text-muted-foreground" };
              return (
                <li key={m.id} className="flex items-center gap-3 px-4 py-3">
                  <EntityAvatar name={m.client_name} photoUrl={m.client_photo_url} size="md" alt="" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{m.client_name || m.to_phone}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {TYPE_LABELS[m.type] ?? m.type} · {fmtDateTime(m.status === "queued" ? m.run_after : m.created_at)}
                    </p>
                  </div>
                  <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium", status.cls)}>
                    {status.label}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </section>
    </div>
  );
}

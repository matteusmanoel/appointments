import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Users } from "lucide-react";
import { EntityAvatar } from "@/components/EntityAvatar";
import {
  ClientDrawerHost,
  ExpandButton,
  ExpandDialog,
  InlineSkeletonRows,
  InlineSpinner,
  MoreHint,
  ROW_BUTTON_CLS,
} from "@/components/intelligence/shared";
import { cn } from "@/lib/utils";
import { reactivationApi, type QueuedReactivation, type ReactivationSuggestion } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { EmptyState } from "@/components/EmptyState";
import { toastError, toastSuccess } from "@/lib/toast-helpers";
import { formatPhone } from "@/lib/format";

const PRESETS = [15, 30, 45, 60] as const;

function reasonLabel(row: Pick<ReactivationSuggestion, "reason" | "detail">): string {
  if (row.reason === "waitlist_missed") return "Fila de espera passou";
  if (row.reason === "no_visit") return `Sem visita há ${row.detail} dias`;
  if (row.reason === "birthday") return "Aniversário hoje";
  if (row.reason === "talked_without_booking") return "Conversou e não marcou há 30 dias";
  return row.reason;
}

function whenLabel(iso: string): string {
  const date = parseISO(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return format(date, "dd/MM 'às' HH:mm", { locale: ptBR });
}

const PREVIEW_LIMIT = 5;

export function ReactivationPanel() {
  const queryClient = useQueryClient();
  const [preset, setPreset] = useState<number | "milestones">("milestones");
  const [custom, setCustom] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [expandOpen, setExpandOpen] = useState(false);
  const [clientId, setClientId] = useState<string | null>(null);

  const customN = Number(custom);
  const customValid = custom.trim() !== "" && Number.isInteger(customN) && customN >= 7 && customN <= 365;
  const windowDays = customValid ? customN : preset === "milestones" ? undefined : preset;

  const suggestions = useQuery({
    queryKey: ["intel-reactivation", windowDays ?? "milestones"],
    queryFn: () => reactivationApi.list(windowDays),
    staleTime: 30_000,
    retry: 1,
    placeholderData: (prev) => prev,
  });
  const queued = useQuery({
    queryKey: ["intel-reactivation-queue"],
    queryFn: () => reactivationApi.queued(),
    refetchInterval: 30_000,
    staleTime: 15_000,
    retry: 1,
  });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["intel-reactivation"] });
    queryClient.invalidateQueries({ queryKey: ["intel-reactivation-queue"] });
  };

  const queueMutation = useMutation({
    mutationFn: (ids: string[]) => reactivationApi.queue(ids),
    onSuccess: (res) => {
      setSelected(new Set());
      refresh();
      const when = res.run_after ? whenLabel(res.run_after) : "";
      toastSuccess(
        res.queued > 0
          ? `${res.queued} na fila${when ? `, sai ${when}` : ""}.`
          : "Ninguém novo entrou na fila.",
      );
    },
    onError: (e) => toastError("Não foi possível colocar na fila.", e),
  });

  const removeMutation = useMutation({
    mutationFn: (id: string) => reactivationApi.remove(id),
    onSuccess: () => {
      refresh();
      toastSuccess("Retirado da fila.");
    },
    onError: (e) => toastError("Não foi possível tirar da fila.", e),
  });

  const rows = suggestions.data ?? [];
  const queuedRows = queued.data ?? [];
  const allChecked = rows.length > 0 && rows.every((row) => selected.has(row.client_id));
  const refreshing = (suggestions.isFetching && !suggestions.isLoading) || (queued.isFetching && !queued.isLoading);

  const toggle = (id: string, on: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const filters = (
    <div className="flex flex-wrap items-center gap-1.5 border-b px-4 py-2">
      {[
        { key: "milestones" as const, label: "15, 30, 45 e 60" },
        ...PRESETS.map((days) => ({ key: days, label: `${days} dias` })),
      ].map((opt) => (
        <button
          key={opt.key}
          type="button"
          className={cn(
            "rounded-full px-2.5 py-1 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            !customValid && preset === opt.key ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
          )}
          onClick={() => {
            setPreset(opt.key);
            setCustom("");
          }}
        >
          {opt.label}
        </button>
      ))}
      <input
        type="number"
        min={7}
        max={365}
        inputMode="numeric"
        placeholder="Outro"
        aria-label="Janela de visita em dias"
        value={custom}
        onChange={(e) => setCustom(e.target.value)}
        className="h-7 w-20 rounded-md border bg-background px-2 text-xs"
      />
    </div>
  );

  const renderSuggestion = (row: ReactivationSuggestion, roomy: boolean) => {
    const label = row.name || "Sem nome";
    return (
      <li key={row.client_id} className={cn("flex items-center gap-3 px-4", roomy ? "py-3.5" : "py-2.5")}>
        <Checkbox
          checked={selected.has(row.client_id)}
          onCheckedChange={(value) => toggle(row.client_id, value === true)}
          aria-label={row.name ?? row.phone}
        />
        <button
          type="button"
          className={cn(ROW_BUTTON_CLS, "flex-1 px-1 py-0.5")}
          onClick={() => setClientId(row.client_id)}
          aria-label={`Abrir cliente ${label}`}
        >
          <EntityAvatar name={row.name} photoUrl={row.client_photo_url} size="md" alt="" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{label}</p>
            <p className="truncate text-xs text-muted-foreground">{formatPhone(row.phone)}</p>
          </div>
        </button>
        <span className="max-w-[9rem] shrink-0 text-right text-xs text-muted-foreground">{reasonLabel(row)}</span>
      </li>
    );
  };

  const renderQueued = (row: QueuedReactivation, roomy: boolean) => {
    const label = row.name || "Sem nome";
    const info = (
      <>
        <EntityAvatar name={row.name} photoUrl={row.client_photo_url} size="md" alt="" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{label}</p>
          <p className="truncate text-xs text-muted-foreground">
            {row.phone ? `${formatPhone(row.phone)} · ` : ""}
            sai {whenLabel(row.run_after)}
          </p>
        </div>
      </>
    );
    return (
      <li key={row.id} className={cn("flex items-center gap-3 px-4", roomy ? "py-3.5" : "py-2.5")}>
        {row.client_id ? (
          <button
            type="button"
            className={cn(ROW_BUTTON_CLS, "flex-1 px-1 py-0.5")}
            onClick={() => setClientId(row.client_id)}
            aria-label={`Abrir cliente ${label}`}
          >
            {info}
          </button>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-3">{info}</div>
        )}
        <Button
          size="sm"
          variant="ghost"
          className="h-8 shrink-0"
          disabled={removeMutation.isPending}
          onClick={() => removeMutation.mutate(row.id)}
        >
          Tirar
        </Button>
      </li>
    );
  };

  const suggestionsBlock = (list: ReactivationSuggestion[], roomy: boolean, withHint: boolean) => (
    <>
      {suggestions.isLoading && <InlineSkeletonRows count={3} />}
      {suggestions.isError && rows.length === 0 && (
        <EmptyState
          className="min-h-[8rem]"
          icon={<Users className="h-12 w-12" strokeWidth={1.5} />}
          title="Não foi possível carregar"
          description="A lista de reativação não respondeu."
          action={
            <Button type="button" size="sm" variant="outline" onClick={() => suggestions.refetch()}>
              Tentar de novo
            </Button>
          }
        />
      )}
      {!suggestions.isLoading && !suggestions.isError && rows.length === 0 && (
        <EmptyState
          className="min-h-[8rem]"
          icon={<Users className="h-12 w-12" strokeWidth={1.5} />}
          title="Ninguém para reativar"
          description="Nenhum cliente nesta janela."
        />
      )}
      {rows.length > 0 && (
        <>
          <div className="flex items-center gap-3 border-b px-4 py-2">
            <Checkbox
              checked={allChecked}
              onCheckedChange={(value) => setSelected(value === true ? new Set(rows.map((row) => row.client_id)) : new Set())}
              aria-label="Marcar todos"
            />
            <span className="text-xs text-muted-foreground">
              {selected.size > 0 ? `${selected.size} selecionado${selected.size === 1 ? "" : "s"}` : `${rows.length} sugeridos`}
            </span>
            <Button
              size="sm"
              className="ml-auto h-8"
              disabled={selected.size === 0 || queueMutation.isPending}
              onClick={() => queueMutation.mutate([...selected])}
            >
              Colocar na fila
            </Button>
          </div>
          <ul className="divide-y">{list.map((row) => renderSuggestion(row, roomy))}</ul>
          {withHint && <MoreHint hidden={rows.length - list.length} onClick={() => setExpandOpen(true)} />}
        </>
      )}
    </>
  );

  const queueBlock = (list: QueuedReactivation[], roomy: boolean, withHint: boolean) => (
    <div className="mt-auto border-t">
      <p className="px-4 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        Na fila{queuedRows.length > 0 ? ` (${queuedRows.length})` : ""}
      </p>
      {queued.isLoading && <InlineSkeletonRows count={1} />}
      {queued.isError && queuedRows.length === 0 && (
        <p className="px-4 pb-3 text-xs text-muted-foreground">Não foi possível carregar a fila de envio.</p>
      )}
      {!queued.isLoading && !queued.isError && queuedRows.length === 0 && (
        <p className="px-4 pb-3 text-xs text-muted-foreground">Ninguém aguardando envio.</p>
      )}
      <ul className="divide-y">{list.map((row) => renderQueued(row, roomy))}</ul>
      {withHint && <MoreHint hidden={queuedRows.length - list.length} onClick={() => setExpandOpen(true)} />}
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto">
      <div className="flex shrink-0 items-center gap-2 border-b px-4 py-1.5">
        <span className="text-xs font-medium text-muted-foreground">Reativação</span>
        <InlineSpinner active={refreshing} />
        <span className="ml-auto">
          <ExpandButton onClick={() => setExpandOpen(true)} />
        </span>
      </div>
      {filters}
      {suggestionsBlock(rows.slice(0, PREVIEW_LIMIT), false, true)}
      {queueBlock(queuedRows.slice(0, PREVIEW_LIMIT), false, true)}
      <ExpandDialog
        open={expandOpen}
        onOpenChange={setExpandOpen}
        title="Reativação"
        description="Clientes sugeridos e fila de envio."
      >
        {filters}
        {suggestionsBlock(rows, true, false)}
        {queueBlock(queuedRows, true, false)}
      </ExpandDialog>
      <ClientDrawerHost clientId={clientId} onClose={() => setClientId(null)} />
    </div>
  );
}

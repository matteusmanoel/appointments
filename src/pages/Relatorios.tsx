import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Button } from "@/components/ui/button";
import { FileDown, Columns, Search, SlidersHorizontal } from "lucide-react";
import {
  appointmentsApi,
  barbersApi,
  type AppointmentListItem,
  serviceLabel,
} from "@/lib/api";
import { formatPhoneDisplay } from "@/lib/input-masks";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  FiltersBar,
  FiltersBarField,
} from "@/components/appointments/FiltersBar";
import { Checkbox } from "@/components/ui/checkbox";
import { LoadingState } from "@/components/LoadingState";
import { EmptyState } from "@/components/EmptyState";
import { buildCsv, downloadCsv } from "@/lib/csv";
import { useAuth } from "@/contexts/AuthContext";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useMobilePageTitle } from "@/components/layout/mobile-page-title";
import { formatBRL } from "@/lib/format";
import { cn } from "@/lib/utils";
import { NotificationsReport } from "@/components/reports/NotificationsReport";

const COLUMN_IDS = [
  "data",
  "hora",
  "cliente",
  "telefone",
  "barbeiro",
  "servicos",
  "status",
  "valor",
  "comissao",
] as const;

const COLUMN_LABELS: Record<(typeof COLUMN_IDS)[number], string> = {
  data: "Data",
  hora: "Hora",
  cliente: "Cliente",
  telefone: "Telefone",
  barbeiro: "Barbeiro",
  servicos: "Serviços",
  status: "Status",
  valor: "Valor",
  comissao: "Comissão",
};

const STATUS_LABELS: Record<string, string> = {
  pending: "Pendente",
  confirmed: "Confirmado",
  completed: "Concluído",
  cancelled: "Cancelado",
  no_show: "Faltou",
};

const STORAGE_KEY = "navalhia-reports-columns";

function getStoredColumns(profileId: string | undefined): (typeof COLUMN_IDS)[number][] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [...COLUMN_IDS];
    const parsed = JSON.parse(raw) as unknown;
    const byUser = typeof parsed === "object" && parsed !== null && "profileId" in parsed
      ? (parsed as { profileId: string; columns: string[] })
      : null;
    if (byUser && byUser.profileId === profileId && Array.isArray(byUser.columns)) {
      return byUser.columns.filter((c): c is (typeof COLUMN_IDS)[number] =>
        COLUMN_IDS.includes(c as (typeof COLUMN_IDS)[number]),
      );
    }
    if (Array.isArray(parsed)) {
      return parsed.filter((c): c is (typeof COLUMN_IDS)[number] =>
        COLUMN_IDS.includes(c as (typeof COLUMN_IDS)[number]),
      );
    }
  } catch {
    // ignore
  }
  return [...COLUMN_IDS];
}

function setStoredColumns(profileId: string | undefined, columns: (typeof COLUMN_IDS)[number][]) {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(profileId ? { profileId, columns } : columns),
    );
  } catch {
    // ignore
  }
}

function getCellValue(apt: AppointmentListItem, colId: (typeof COLUMN_IDS)[number]): string {
  switch (colId) {
    case "data": {
      const raw = apt.scheduled_date;
      const datePart = raw != null ? String(raw).trim().slice(0, 10) : "";
      if (!datePart || !/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return "—";
      const d = new Date(datePart + "T12:00:00");
      if (Number.isNaN(d.getTime())) return "—";
      return format(d, "dd/MM/yyyy", { locale: ptBR });
    }
    case "hora": {
      const t = apt.scheduled_time;
      if (t == null) return "—";
      const s = String(t);
      if (!/^\d{1,2}:\d{2}/.test(s)) return "—";
      return s.slice(0, 5);
    }
    case "cliente":
      return apt.client_name ?? "—";
    case "telefone":
      return apt.client_phone ? formatPhoneDisplay(apt.client_phone) : "—";
    case "barbeiro":
      return apt.barber_name ?? "—";
    case "servicos":
      return serviceLabel(apt.service_names, apt.service_name) || "—";
    case "status":
      return STATUS_LABELS[apt.status] ?? apt.status ?? "—";
    case "valor":
      return formatBRL(apt.price);
    case "comissao":
      return apt.commission_amount != null
        ? formatBRL(apt.commission_amount)
        : "—";
    default:
      return "—";
  }
}

function AgendamentosReport() {
  useMobilePageTitle("Relatórios");
  const { profile } = useAuth();
  const profileId = profile?.id;

  const [range, setRange] = useState<{ from: Date; to: Date } | null>(() => {
    const to = new Date();
    const from = new Date();
    from.setMonth(from.getMonth() - 1);
    return { from, to };
  });
  const [filterSearch, setFilterSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("__all__");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersActive = statusFilter !== "__all__" || filterSearch.trim() !== "";
  const [visibleColumns, setVisibleColumns] = useState<(typeof COLUMN_IDS)[number][]>(() =>
    getStoredColumns(profileId),
  );

  useEffect(() => {
    setStoredColumns(profileId, visibleColumns);
  }, [profileId, visibleColumns]);

  const fromStr = range ? format(range.from, "yyyy-MM-dd") : "";
  const toStr = range ? format(range.to, "yyyy-MM-dd") : "";

  const { data: barbers = [] } = useQuery({
    queryKey: ["barbers"],
    queryFn: () => barbersApi.list(),
  });

  const { data: appointmentsRaw = [], isLoading } = useQuery({
    queryKey: [
      "appointments",
      "reports",
      fromStr,
      toStr,
      filterSearch,
      statusFilter,
    ],
    queryFn: () =>
      appointmentsApi.list({
        from: fromStr,
        to: toStr,
        status: statusFilter !== "__all__" ? statusFilter : undefined,
        search: filterSearch.trim() || undefined,
      }),
    enabled: !!fromStr && !!toStr,
  });

  const appointments = appointmentsRaw;

  const toggleColumn = (colId: (typeof COLUMN_IDS)[number]) => {
    setVisibleColumns((prev) =>
      prev.includes(colId)
        ? prev.filter((c) => c !== colId)
        : [...prev, colId].sort(
            (a, b) => COLUMN_IDS.indexOf(a) - COLUMN_IDS.indexOf(b),
          ),
    );
  };

  const handleExportCsv = () => {
    const header = visibleColumns.map((id) => COLUMN_LABELS[id]);
    const rows = appointments.map((apt) =>
      visibleColumns.map((id) => getCellValue(apt, id)),
    );
    const content = buildCsv(header, rows);
    const filename = `agendamentos_${fromStr}_${toStr}.csv`;
    downloadCsv(content, filename);
  };

  return (
    <div className="space-y-6">
      <div className="max-md:hidden">
        <h1 className="text-2xl font-bold text-foreground">Relatórios</h1>
        <p className="text-muted-foreground mt-1">
          Agendamentos por período. Ajuste as colunas e exporte em CSV.
        </p>
      </div>

      <div className="flex items-center justify-end gap-2 md:hidden max-md:!mt-0">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="relative"
          onClick={() => setFiltersOpen(true)}
          aria-label={filtersActive ? "Filtros ativos" : "Filtros"}
        >
          <SlidersHorizontal className="h-5 w-5" />
          {filtersActive ? (
            <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-primary" aria-hidden />
          ) : null}
        </Button>
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="icon" aria-label="Colunas">
              <Columns className="h-4 w-4" />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-56 p-2">
            <div className="mb-2 text-sm font-medium">Exibir colunas</div>
            <div className="flex max-h-[280px] flex-col gap-2 overflow-y-auto">
              {COLUMN_IDS.map((id) => (
                <label
                  key={id}
                  className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 hover:bg-muted"
                >
                  <Checkbox
                    checked={visibleColumns.includes(id)}
                    onCheckedChange={() => toggleColumn(id)}
                  />
                  <span className="text-sm">{COLUMN_LABELS[id]}</span>
                </label>
              ))}
            </div>
          </PopoverContent>
        </Popover>
        <Button
          type="button"
          size="icon"
          aria-label="Exportar CSV"
          onClick={handleExportCsv}
          disabled={appointments.length === 0}
        >
          <FileDown className="h-4 w-4" />
        </Button>
      </div>

      <FiltersBar
        className="max-md:hidden"
        left={
          <FiltersBarField label="Status" width="status">
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Todos" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">Todos</SelectItem>
                <SelectItem value="pending">Pendente</SelectItem>
                <SelectItem value="confirmed">Confirmado</SelectItem>
                <SelectItem value="completed">Concluído</SelectItem>
                <SelectItem value="cancelled">Cancelado</SelectItem>
                <SelectItem value="no_show">Faltou</SelectItem>
              </SelectContent>
            </Select>
          </FiltersBarField>
        }
        center={
          <FiltersBarField label="Período" width="date">
            <DateRangePicker value={range} onChange={setRange} className="w-full" />
          </FiltersBarField>
        }
        right={
          <div className="flex flex-wrap items-end gap-2">
            <FiltersBarField label="Buscar" width="barber">
              <div className="relative min-w-[160px]">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Cliente, barbeiro ou serviço"
                  value={filterSearch}
                  onChange={(e) => setFilterSearch(e.target.value)}
                  className="pl-8 h-10 w-full"
                />
              </div>
            </FiltersBarField>
            <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className="gap-2">
              <Columns className="w-4 h-4" />
              Colunas
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-56 p-2">
            <div className="text-sm font-medium mb-2">Exibir colunas</div>
            <div className="flex flex-col gap-2 max-h-[280px] overflow-y-auto">
              {COLUMN_IDS.map((id) => (
                <label
                  key={id}
                  className="flex items-center gap-2 cursor-pointer rounded px-2 py-1.5 hover:bg-muted"
                >
                  <Checkbox
                    checked={visibleColumns.includes(id)}
                    onCheckedChange={() => toggleColumn(id)}
                  />
                  <span className="text-sm">{COLUMN_LABELS[id]}</span>
                </label>
              ))}
            </div>
          </PopoverContent>
        </Popover>
            <Button
              variant="default"
              size="sm"
              className="gap-2"
              onClick={handleExportCsv}
              disabled={appointments.length === 0}
            >
              <FileDown className="w-4 h-4" />
              Exportar CSV
            </Button>
          </div>
        }
      />

      {isLoading ? (
        <LoadingState />
      ) : appointments.length === 0 ? (
        <div className="stat-card">
          <EmptyState
            icon={<FileDown className="h-12 w-12" strokeWidth={1.5} />}
            title="Nenhum agendamento no período"
            description="Ajuste o período ou os filtros e tente novamente."
          />
        </div>
      ) : (
        <>
        {/* Mobile (< md): cards legíveis em vez da tabela espremida. */}
        <ul className="space-y-3 md:hidden" data-testid="relatorios-cards" aria-label="Agendamentos do período">
          {appointments.map((apt) => {
            const details = visibleColumns.filter((id) => id !== "cliente" && id !== "valor");
            return (
              <li key={apt.id} className="stat-card space-y-3 p-4">
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 break-words font-semibold text-foreground">
                    {visibleColumns.includes("cliente") ? getCellValue(apt, "cliente") : getCellValue(apt, "data")}
                  </p>
                  {visibleColumns.includes("valor") && (
                    <span className="shrink-0 font-semibold tabular-nums text-foreground">
                      {getCellValue(apt, "valor")}
                    </span>
                  )}
                </div>
                {details.length > 0 && (
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                    {details.map((id) => (
                      <div key={id} className={cn("min-w-0", id === "servicos" && "col-span-2")}>
                        <dt className="text-xs text-muted-foreground">{COLUMN_LABELS[id]}</dt>
                        <dd className="break-words text-foreground">{getCellValue(apt, id)}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </li>
            );
          })}
        </ul>
        <div className="stat-card hidden overflow-hidden p-0 md:block">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/30">
                  {visibleColumns.map((id) => (
                    <th
                      key={id}
                      className="text-left font-medium text-foreground px-4 py-3 whitespace-nowrap"
                    >
                      {COLUMN_LABELS[id]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {appointments.map((apt) => (
                  <tr
                    key={apt.id}
                    className="border-b border-border/50 hover:bg-muted/20"
                  >
                    {visibleColumns.map((id) => (
                      <td
                        key={id}
                        className="px-4 py-2 text-muted-foreground whitespace-nowrap"
                      >
                        {getCellValue(apt, id)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        </>
      )}
      <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
        <SheetContent
          side="bottom"
          className="rounded-t-2xl pb-[max(1.5rem,env(safe-area-inset-bottom))]"
          onOpenAutoFocus={(event) => event.preventDefault()}
        >
          <SheetHeader className="text-left">
            <SheetTitle>Filtros</SheetTitle>
            <SheetDescription className="sr-only">
              Período, busca e status dos agendamentos
            </SheetDescription>
          </SheetHeader>
          <div className="mt-4 space-y-4">
            <div className="space-y-2">
              <Label>Período</Label>
              <DateRangePicker value={range} onChange={setRange} className="w-full" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="relatorios-filtro-busca">Buscar</Label>
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="relatorios-filtro-busca"
                  placeholder="Cliente, barbeiro ou serviço"
                  value={filterSearch}
                  onChange={(e) => setFilterSearch(e.target.value)}
                  className="h-11 w-full pl-8 text-base"
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Status</Label>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="h-11 w-full" aria-label="Status">
                  <SelectValue placeholder="Todos" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">Todos</SelectItem>
                  <SelectItem value="pending">Pendente</SelectItem>
                  <SelectItem value="confirmed">Confirmado</SelectItem>
                  <SelectItem value="completed">Concluído</SelectItem>
                  <SelectItem value="cancelled">Cancelado</SelectItem>
                  <SelectItem value="no_show">Faltou</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="mt-6 flex gap-3">
            <Button
              type="button"
              variant="outline"
              className="h-11 flex-1"
              onClick={() => {
                setStatusFilter("__all__");
                setFilterSearch("");
              }}
              disabled={!filtersActive}
            >
              Limpar
            </Button>
            <Button type="button" className="h-11 flex-1" onClick={() => setFiltersOpen(false)}>
              Ver resultados
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

type ReportView = "agendamentos" | "notificacoes";

export default function Relatorios() {
  const [view, setView] = useState<ReportView>("agendamentos");
  const options: Array<{ id: ReportView; label: string }> = [
    { id: "agendamentos", label: "Agendamentos" },
    { id: "notificacoes", label: "Notificações" },
  ];
  return (
    <div className="space-y-6">
      <div role="tablist" aria-label="Tipo de relatório" className="inline-flex rounded-lg bg-muted p-1">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            role="tab"
            aria-selected={view === o.id}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              view === o.id ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
            onClick={() => setView(o.id)}
          >
            {o.label}
          </button>
        ))}
      </div>
      {view === "agendamentos" ? (
        <AgendamentosReport />
      ) : (
        <>
          <div className="max-md:hidden">
            <h1 className="text-2xl font-bold text-foreground">Relatórios</h1>
            <p className="mt-1 text-muted-foreground">Lembretes e reengajamento enviados aos clientes.</p>
          </div>
          <NotificationsReport />
        </>
      )}
    </div>
  );
}

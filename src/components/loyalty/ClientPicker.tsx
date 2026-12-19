import { useMemo, useState } from "react";
import { Check, Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { matchesSearch } from "./rewardUtils";

export type PickerClient = { id: string; name: string; phone: string; loyalty_points: number };

interface Props {
  clients: PickerClient[];
  value: string;
  onChange: (id: string) => void;
  loading?: boolean;
  disabled?: boolean;
}

const MAX_VISIBLE = 40;

/** Busca de cliente (nome ou telefone, sem acentos) com saldo de pontos. */
export function ClientPicker({ clients, value, onChange, loading, disabled }: Props) {
  const [query, setQuery] = useState("");
  const selected = clients.find((c) => c.id === value);

  const filtered = useMemo(
    () => clients.filter((c) => matchesSearch(query, c.name, c.phone)).slice(0, MAX_VISIBLE),
    [clients, query],
  );

  if (selected) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border bg-muted/30 p-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{selected.name}</p>
          <p className="truncate text-xs text-muted-foreground">
            {selected.phone} · {selected.loyalty_points ?? 0} pts
          </p>
        </div>
        {!disabled && (
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange("")} aria-label="Trocar cliente">
            <X className="mr-1 h-4 w-4" />
            Trocar
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar cliente por nome ou telefone"
          className="pl-9"
          aria-label="Buscar cliente"
          disabled={disabled}
        />
      </div>
      <div className="h-44 overflow-y-auto rounded-lg border scrollbar-thin" role="listbox" aria-label="Clientes">
        {loading ? (
          <p className="p-3 text-sm text-muted-foreground">Carregando clientes…</p>
        ) : filtered.length === 0 ? (
          <p className="p-3 text-sm text-muted-foreground">Nenhum cliente encontrado.</p>
        ) : (
          filtered.map((c) => (
            <button
              key={c.id}
              type="button"
              role="option"
              aria-selected={false}
              onClick={() => onChange(c.id)}
              className={cn(
                "flex w-full items-center justify-between gap-2 border-b px-3 py-2 text-left last:border-b-0",
                "hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none",
              )}
            >
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{c.name}</span>
                <span className="block truncate text-xs text-muted-foreground">{c.phone}</span>
              </span>
              <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                {c.loyalty_points ?? 0} pts
                <Check className="h-3.5 w-3.5 opacity-0" />
              </span>
            </button>
          ))
        )}
      </div>
    </div>
  );
}

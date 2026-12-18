import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Plus, UserPlus } from "lucide-react";

const CREATE_VALUE = "__create__";

export type EntitySelectWithCreateProps = {
  value: string | undefined;
  onValueChange: (value: string) => void;
  options: { value: string; label: string }[];
  placeholder?: string;
  /** Rótulo do atalho de criação inline (sempre visível no topo da lista). */
  createLabel: string;
  onSelectCreate: () => void;
  /** Mensagem exibida quando ainda não há itens cadastrados. */
  emptyTitle?: string;
  emptyDescription?: string;
  disabled?: boolean;
  /** Optional class for the trigger */
  triggerClassName?: string;
  autoFocus?: boolean;
};

/**
 * Select com atalho "+ Novo ..." inline. Com a lista vazia, mostra um empty state
 * amigável e o atalho continua como item selecionável (toque e teclado funcionam).
 */
export function EntitySelectWithCreate({
  value,
  onValueChange,
  options,
  placeholder = "Selecione...",
  createLabel,
  onSelectCreate,
  emptyTitle = "Nenhum item cadastrado ainda",
  emptyDescription,
  disabled,
  triggerClassName,
  autoFocus,
}: EntitySelectWithCreateProps) {
  const handleValueChange = (v: string) => {
    if (v === CREATE_VALUE) {
      onSelectCreate();
      return;
    }
    onValueChange(v);
  };

  // Sempre controlado (string): evita o aviso "uncontrolled to controlled" do Radix.
  const effectiveValue = !value || value === CREATE_VALUE ? "" : value;
  const empty = options.length === 0;

  return (
    <Select value={effectiveValue} onValueChange={handleValueChange} disabled={disabled}>
      <SelectTrigger className={triggerClassName} autoFocus={autoFocus}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {empty && (
          <div
            data-testid="entity-select-empty"
            className="flex flex-col items-center gap-1.5 px-3 pb-2 pt-4 text-center"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <UserPlus className="h-4 w-4" aria-hidden />
            </span>
            <p className="text-sm font-medium text-foreground">{emptyTitle}</p>
            {emptyDescription && <p className="text-xs text-muted-foreground">{emptyDescription}</p>}
          </div>
        )}
        <SelectItem value={CREATE_VALUE} className="font-semibold text-primary focus:text-primary">
          <span className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center pointer-events-none">
            <Plus className="h-4 w-4 stroke-[3]" aria-hidden />
          </span>
          <span>{createLabel}</span>
        </SelectItem>
        {!empty && (
          <>
            <div className="my-1 border-t border-border" role="separator" />
            {options.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </>
        )}
      </SelectContent>
    </Select>
  );
}

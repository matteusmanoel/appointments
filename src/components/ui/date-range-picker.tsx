import * as React from "react";
import { format, subDays, startOfMonth, endOfMonth, type Locale } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Calendar as CalendarIcon, X } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";

type RangeValue = { from: Date | null; to: Date | null } | null;

export type TriggerVariant = "compact" | "verbose";
export type MobileVariant = "compact" | "verbose" | "auto";

export interface DateRangePickerProps {
  value: RangeValue;
  onChange: (range: RangeValue) => void;
  disabled?: boolean;
  className?: string;
  /** Compact = short format (dd/MM/yyyy). Verbose = long format by extent (pt-BR). Default: verbose */
  triggerVariant?: TriggerVariant;
  /** On mobile: compact, verbose, or auto (compact when narrow). Default: auto */
  mobileVariant?: MobileVariant;
}

const PRESETS = [
  {
    label: "Hoje",
    getValue: () => {
      const today = new Date();
      return { from: today, to: today };
    },
  },
  {
    label: "Últimos 7 dias",
    getValue: () => {
      const today = new Date();
      return { from: subDays(today, 6), to: today };
    },
  },
  {
    label: "Últimos 30 dias",
    getValue: () => {
      const today = new Date();
      return { from: subDays(today, 29), to: today };
    },
  },
  {
    label: "Mês atual",
    getValue: () => {
      const today = new Date();
      return { from: startOfMonth(today), to: endOfMonth(today) };
    },
  },
];

function formatRangeCompact(from: Date, to: Date | null, locale: Locale) {
  if (!to || from.getTime() === to.getTime()) {
    return format(from, "dd/MM/yyyy", { locale });
  }
  return `${format(from, "dd/MM/yyyy", { locale })} - ${format(to, "dd/MM/yyyy", { locale })}`;
}

function shortDay(d: Date, locale: Locale) {
  return format(d, "d MMM", { locale }).replace(/\./g, "");
}

/** Formato curto para celular, ex.: `18 nov – 18 dez`. */
function formatRangeShort(from: Date, to: Date | null, locale: Locale) {
  if (!to || from.getTime() === to.getTime()) return shortDay(from, locale);
  return `${shortDay(from, locale)} – ${shortDay(to, locale)}`;
}

function formatRangeVerbose(from: Date, to: Date | null, locale: Locale) {
  const fromStr = format(from, "EEEE, d 'de' MMMM", { locale });
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  if (!to || from.getTime() === to.getTime()) {
    return cap(fromStr);
  }
  const toStr = format(to, "EEEE, d 'de' MMMM", { locale });
  return `${cap(fromStr)} – ${cap(toStr)}`;
}

export function DateRangePicker({
  value,
  onChange,
  disabled,
  className,
  triggerVariant = "verbose",
  mobileVariant = "auto",
}: DateRangePickerProps) {
  const [open, setOpen] = React.useState(false);
  const isMobile = useIsMobile();

  const useVerboseTrigger = React.useMemo(() => {
    if (mobileVariant === "auto") return !isMobile && triggerVariant === "verbose";
    if (mobileVariant === "verbose") return true;
    return triggerVariant === "verbose";
  }, [isMobile, mobileVariant, triggerVariant]);

  const displayValue = React.useMemo(() => {
    if (!value?.from) return "Período";
    const from = value.from;
    const to = value.to ?? null;
    if (isMobile && mobileVariant !== "verbose") return formatRangeShort(from, to, ptBR);
    return useVerboseTrigger
      ? formatRangeVerbose(from, to, ptBR)
      : formatRangeCompact(from, to, ptBR);
  }, [value, useVerboseTrigger, isMobile, mobileVariant]);

  // Rascunho local: nada é aplicado até o usuário tocar em «Aplicar».
  const [draft, setDraft] = React.useState<RangeValue>(value);

  const handleOpenChange = React.useCallback(
    (next: boolean) => {
      if (next) setDraft(value);
      setOpen(next);
    },
    [value],
  );

  const handleSelect = React.useCallback((range: { from?: Date; to?: Date } | undefined) => {
    setDraft(range?.from ? { from: range.from, to: range.to ?? null } : null);
  }, []);

  const handleApply = React.useCallback(() => {
    if (!draft?.from) return;
    onChange({ from: draft.from, to: draft.to ?? draft.from });
    setOpen(false);
  }, [draft, onChange]);

  const handleCancel = React.useCallback(() => setOpen(false), []);

  const handleClear = React.useCallback(() => setDraft(null), []);

  const trigger = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={disabled}
      onClick={isMobile ? () => handleOpenChange(true) : undefined}
      className={cn(
        "h-10 px-3 gap-2 justify-start",
        !value?.from && "text-muted-foreground",
        className,
      )}
    >
      <CalendarIcon className="h-4 w-4 shrink-0 text-muted-foreground" />
      <span className={cn(isMobile ? "whitespace-nowrap" : "truncate max-w-full")}>{displayValue}</span>
    </Button>
  );

  const calendarClassNames = isMobile
    ? {
        months: "flex flex-col",
        month: "space-y-3",
        head_cell: "text-muted-foreground w-[min(2.75rem,calc((100vw-1.5rem)/7))] text-xs font-normal",
        cell: "h-11 w-[min(2.75rem,calc((100vw-1.5rem)/7))] p-0 text-center text-base relative focus-within:relative focus-within:z-20 [&:has([aria-selected])]:bg-accent",
        day: "h-11 w-full p-0 text-base font-normal rounded-full aria-selected:opacity-100",
        row: "flex w-full mt-1",
      }
    : {
        head_cell: "text-muted-foreground w-10 text-[0.8rem] font-normal",
        cell: "h-10 w-10 p-0 text-center text-sm relative focus-within:relative focus-within:z-20 [&:has([aria-selected])]:bg-accent",
        day: "h-10 w-10 p-0 text-sm font-normal rounded-full aria-selected:opacity-100",
        row: "flex w-full mt-1",
      };

  const body = (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <div className="flex flex-1 flex-wrap gap-1.5">
          {PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className="h-8 rounded-full border border-border bg-transparent px-3 text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => setDraft(preset.getValue())}
            >
              {preset.label}
            </button>
          ))}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground"
          onClick={handleClear}
          aria-label="Limpar período"
        >
          <X className="h-4 w-4" />
        </Button>
      </div>
      <Calendar
        mode="range"
        numberOfMonths={isMobile ? 1 : 2}
        selected={draft?.from ? { from: draft.from, to: draft.to ?? undefined } : undefined}
        defaultMonth={draft?.from ?? undefined}
        onSelect={(range) => handleSelect(range ?? undefined)}
        initialFocus
        className={cn(isMobile ? "mx-auto p-0" : "p-0")}
        classNames={calendarClassNames}
      />
      <div className="flex gap-2 border-t pt-3 sm:justify-end">
        <Button type="button" variant="outline" className="h-11 flex-1 sm:h-9 sm:flex-none" onClick={handleCancel}>
          Cancelar
        </Button>
        <Button type="button" className="h-11 flex-1 sm:h-9 sm:flex-none" disabled={!draft?.from} onClick={handleApply}>
          Aplicar
        </Button>
      </div>
    </div>
  );

  // No celular, painel inferior: nunca vaza acima da tela, nem dentro de outro Sheet/filtro.
  if (isMobile) {
    return (
      <>
        {trigger}
        <Sheet open={open} onOpenChange={handleOpenChange}>
          <SheetContent side="bottom" className="max-h-[92dvh] overflow-y-auto p-3 pt-10">
            <SheetTitle className="sr-only">Escolher período</SheetTitle>
            <SheetDescription className="sr-only">Selecione o período ou use um atalho.</SheetDescription>
            {body}
          </SheetContent>
        </Sheet>
      </>
    );
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        className="w-auto max-h-[80dvh] max-w-[calc(100vw-1rem)] overflow-y-auto p-3"
        align="center"
        collisionPadding={8}
        avoidCollisions
      >
        {body}
      </PopoverContent>
    </Popover>
  );
}

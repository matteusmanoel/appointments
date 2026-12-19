import { Info } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/** Explicação secundária, fora do fluxo principal — o celular fica com o texto curto. */
export function InfoHint({ text, label = "Mais informações" }: { text: string; label?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          className="relative -m-2.5 inline-flex h-10 min-h-10 w-10 min-w-10 shrink-0 items-center justify-center rounded-full text-current opacity-60 hover:opacity-100"
        >
          <Info className="h-3.5 w-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent className="max-w-[240px] text-left text-xs leading-snug">{text}</TooltipContent>
    </Tooltip>
  );
}

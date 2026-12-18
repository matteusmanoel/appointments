import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Props = {
  onCtaClick: () => void;
  className?: string;
};

/**
 * Barra fixa de CTA da LP no mobile. Textos curtos e sem truncamento em 390px:
 * o título quebra no máximo em 2 linhas e o botão encolhe o rótulo em telas estreitas.
 */
export function StickyCtaBar({ onCtaClick, className }: Props) {
  return (
    <div
      data-testid="lp-sticky-cta"
      className={cn(
        "fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[hsl(0_0%_4%)]/95 text-white backdrop-blur",
        "px-4 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]",
        className
      )}
    >
      <div className="max-w-6xl mx-auto flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold leading-tight">Atendente 24h no WhatsApp</p>
          <p className="mt-0.5 text-xs leading-tight text-white/60">Marca, remarca e avisa</p>
        </div>
        <Button
          onClick={onCtaClick}
          className="lp-shimmer h-10 shrink-0 px-4 text-sm text-white shadow-[0_0_16px_hsl(239_84%_62%/0.4)]"
          aria-label="Quero meu atendente 24h"
        >
          Quero o meu
        </Button>
      </div>
    </div>
  );
}

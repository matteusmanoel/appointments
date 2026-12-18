import { ReactNode, useState } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

const STORAGE_PREFIX = "navalhia_guide_dismissed:";

function readDismissed(id: string): boolean {
  try {
    return localStorage.getItem(STORAGE_PREFIX + id) === "1";
  } catch {
    return false;
  }
}

export interface GuideCardAction {
  label: string;
  onClick?: () => void;
  href?: string;
}

export interface GuideCardProps {
  /** Identificador estável; usado para persistir o dispensar. */
  id: string;
  icon: ReactNode;
  title: string;
  /** Uma linha. */
  hint?: string;
  action?: GuideCardAction;
  /** Mostra o botão de dispensar (persistido em localStorage). */
  dismissible?: boolean;
  className?: string;
}

/** Card curto e interativo que substitui blocos de texto explicativo. */
export function GuideCard({ id, icon, title, hint, action, dismissible = false, className }: GuideCardProps) {
  const [dismissed, setDismissed] = useState(() => (dismissible ? readDismissed(id) : false));
  if (dismissed) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(STORAGE_PREFIX + id, "1");
    } catch {
      /* storage indisponível: esconde só nesta sessão */
    }
    setDismissed(true);
  };

  const actionClass =
    "mt-2 inline-flex min-h-[32px] items-center rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <div
      data-testid={`guide-card-${id}`}
      className={cn(
        "group relative flex w-[260px] shrink-0 snap-start items-start gap-3 overflow-hidden rounded-xl border border-primary/20 bg-card p-3.5 shadow-sm",
        "animate-in fade-in slide-in-from-bottom-2 duration-500",
        "transition-all hover:-translate-y-0.5 hover:shadow-md",
        "motion-reduce:animate-none motion-reduce:transition-none motion-reduce:hover:translate-y-0",
        "md:w-auto",
        className,
      )}
    >
      {/* brilho animado (decorativo) */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-primary/10 to-transparent animate-sheen motion-reduce:hidden"
      />
      <span
        aria-hidden
        className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary animate-glow-pulse motion-reduce:animate-none"
      >
        <span className="animate-float-soft motion-reduce:animate-none [&>svg]:h-4 [&>svg]:w-4">{icon}</span>
      </span>
      <div className="relative min-w-0 flex-1">
        <p className="pr-5 text-sm font-semibold leading-tight text-foreground">{title}</p>
        {hint && <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{hint}</p>}
        {action &&
          (action.href ? (
            <a href={action.href} onClick={action.onClick} className={actionClass}>
              {action.label}
            </a>
          ) : (
            <button type="button" onClick={action.onClick} className={actionClass}>
              {action.label}
            </button>
          ))}
      </div>
      {dismissible && (
        <button
          type="button"
          aria-label="Dispensar dica"
          onClick={dismiss}
          className="absolute right-1.5 top-1.5 inline-flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground opacity-70 hover:bg-muted hover:opacity-100"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

/** Linha rolável (snap-x) no celular; grade no desktop. */
export function GuideCardRow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "-mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-1 md:mx-0 md:grid md:grid-cols-2 md:overflow-visible md:px-0 lg:grid-cols-3",
        className,
      )}
    >
      {children}
    </div>
  );
}

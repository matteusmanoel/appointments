import { Link, useLocation } from "react-router-dom";
import { LayoutDashboard, Calendar, BrainCircuit, BarChart3, Menu } from "lucide-react";
import { cn } from "@/lib/utils";

const items = [
  { name: "Inteligência", href: "/app/inteligencia", icon: BrainCircuit },
  { name: "Painel", href: "/app/dashboard", icon: LayoutDashboard },
  { name: "Agenda", href: "/app/agendamentos", icon: Calendar },
  { name: "Relatórios", href: "/app/relatorios", icon: BarChart3 },
];

interface Props {
  /** Abre a sidebar completa (sheet) a partir do item "Menu". */
  onOpenMenu: () => void;
}

/**
 * Barra de navegação inferior fixa, só no mobile (< md). Acesso rápido às telas essenciais;
 * "Menu" abre a sidebar completa. Respeita safe-area-inset-bottom (iPhone/PWA).
 */
export function MobileBottomNav({ onOpenMenu }: Props) {
  const location = useLocation();

  return (
    <nav
      aria-label="Navegação rápida"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <ul className="mx-auto flex h-[var(--mobile-bottom-nav-h)] max-w-xl items-stretch justify-around">
        {items.map((item) => {
          const active =
            location.pathname === item.href || location.pathname.startsWith(`${item.href}/`);
          return (
            <li key={item.href} className="flex-1">
              <Link
                to={item.href}
                className={cn(
                  "flex h-full min-h-11 flex-col items-center justify-center gap-0.5 py-1.5 text-[11px] font-medium transition-colors touch-manipulation",
                  active ? "text-primary" : "text-muted-foreground hover:text-foreground",
                )}
                aria-current={active ? "page" : undefined}
              >
                <item.icon className={cn("h-5 w-5", active && "drop-shadow-[0_0_6px_hsl(239_84%_62%/0.6)]")} />
                <span>{item.name}</span>
              </Link>
            </li>
          );
        })}
        <li className="flex-1">
          <button
            type="button"
            onClick={onOpenMenu}
            className="flex h-full min-h-11 w-full flex-col items-center justify-center gap-0.5 py-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground touch-manipulation"
          >
            <Menu className="h-5 w-5" />
            <span>Menu</span>
          </button>
        </li>
      </ul>
    </nav>
  );
}

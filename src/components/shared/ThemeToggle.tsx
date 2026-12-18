import { useEffect, useState } from "react";
import { useTheme } from "next-themes";
import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type ThemeToggleProps = { className?: string };

/**
 * Alterna claro ↔ escuro com um toque. Parte de `resolvedTheme` (o tema efetivo, inclusive
 * quando o padrão "system" segue o prefers-color-scheme) e grava a escolha manual no
 * localStorage via next-themes (storageKey "navalhia-theme").
 */
export function ThemeToggle({ className }: ThemeToggleProps) {
  const { resolvedTheme, setTheme } = useTheme();
  // Evita mismatch antes do next-themes resolver o tema no cliente.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const isDark = mounted ? resolvedTheme !== "light" : true;
  const next = isDark ? "light" : "dark";
  const label = isDark ? "Mudar para tema claro" : "Mudar para tema escuro";

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      onClick={() => setTheme(next)}
      aria-label={label}
      title={label}
      data-theme-current={isDark ? "dark" : "light"}
      className={cn(
        "relative h-9 w-9 text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-sidebar-ring",
        className,
      )}
    >
      <Sun
        aria-hidden
        className={cn(
          "h-4 w-4 transition-all duration-300 motion-reduce:transition-none",
          isDark ? "-rotate-90 scale-0 opacity-0" : "rotate-0 scale-100 opacity-100",
        )}
      />
      <Moon
        aria-hidden
        className={cn(
          "absolute h-4 w-4 transition-all duration-300 motion-reduce:transition-none",
          isDark ? "rotate-0 scale-100 opacity-100" : "rotate-90 scale-0 opacity-0",
        )}
      />
    </Button>
  );
}

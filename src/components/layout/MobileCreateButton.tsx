import { Plus } from "lucide-react";

type MobileCreateButtonProps = {
  label: string;
  onClick: () => void;
};

/**
 * Ação principal de criar, só no mobile. O desktop mantém o botão da página.
 * Fica acima da MobileBottomNav (3.5rem + borda + safe-area) com 1rem de respiro.
 */
export function MobileCreateButton({ label, onClick }: MobileCreateButtonProps) {
  return (
    <button
      type="button"
      className="fixed bottom-[calc(var(--mobile-bottom-nav-h)+1rem+env(safe-area-inset-bottom))] right-4 z-[45] flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/30 ring-1 ring-black/5 transition-transform active:scale-95 touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none md:hidden"
      onClick={onClick}
      aria-label={label}
    >
      <Plus className="h-6 w-6" />
    </button>
  );
}

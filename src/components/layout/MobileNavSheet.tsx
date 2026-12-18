import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { Menu } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { SidebarContent } from "./SidebarContent";

interface MobileNavSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Menu lateral do mobile (< md).
 * - Fecha ao tocar em qualquer item e também sempre que a rota muda (rede de segurança).
 * - Largura confortável (85vw, até 320px) deixando à direita o fundo escuro clicável para fechar.
 * - Botão X visível no topo; arrastar para a esquerda continua fechando (SheetContent).
 */
export function MobileNavSheet({ open, onOpenChange }: MobileNavSheetProps) {
  const { pathname } = useLocation();
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;
  const lastPathRef = useRef(pathname);

  useEffect(() => {
    if (lastPathRef.current === pathname) return;
    lastPathRef.current = pathname;
    onOpenChangeRef.current(false);
  }, [pathname]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Abrir menu" className="min-h-[2.75rem] min-w-[2.75rem] touch-manipulation">
          <Menu className="h-5 w-5" />
        </Button>
      </SheetTrigger>
      <SheetContent
        side="left"
        swipeToClose
        closeLabel="Fechar menu"
        closeClassName="z-10 right-3 top-[calc(env(safe-area-inset-top)+0.75rem)] h-10 w-10 bg-sidebar-accent text-sidebar-foreground opacity-100 shadow-sm"
        className="w-[85vw] max-w-[320px] p-0 pt-[env(safe-area-inset-top)] sm:w-[85vw] sm:max-w-[320px]"
        aria-describedby="sheet-menu-desc"
      >
        <SheetHeader className="sr-only">
          <SheetTitle>Menu de navegação</SheetTitle>
          <SheetDescription id="sheet-menu-desc">Navegação principal da aplicação NavalhIA</SheetDescription>
        </SheetHeader>
        <SidebarContent onNavigate={() => onOpenChange(false)} className="h-full" />
      </SheetContent>
    </Sheet>
  );
}

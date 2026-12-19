import { CSSProperties, ReactNode, useCallback, useMemo, useState } from "react";
import { Sidebar } from "./Sidebar";
import { MobileNavSheet } from "./MobileNavSheet";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { ChangePasswordModal, ConfirmDialog } from "@/components/shared";
import { AccountCheckoutModal } from "@/components/CheckoutModal";
import { useNavigate } from "react-router-dom";
import { AiUsageAlertBadge } from "@/components/layout/AiUsageAlertBadge";
import { OnboardingGate } from "@/components/onboarding/OnboardingGate";
import { MobilePageTitleProvider } from "./mobile-page-title";
import { MobileBottomNav } from "./MobileBottomNav";

interface MainLayoutProps {
  children: ReactNode;
}

export function MainLayout({ children }: MainLayoutProps) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileTitle, setMobileTitle] = useState<string | null>(null);
  const mobileTitleValue = useMemo(() => ({ title: mobileTitle, setTitle: setMobileTitle }), [mobileTitle]);
  const { profile, logout } = useAuth();
  const navigate = useNavigate();
  // Modais da sidebar ficam aqui (fora do MobileNavSheet): fechar o menu não pode desmontá-los.
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const requestLogout = useCallback(() => setLogoutConfirmOpen(true), []);
  const requestUpgrade = useCallback(() => setCheckoutOpen(true), []);
  const handleLogout = useCallback(() => {
    logout();
    navigate("/login", { replace: true });
  }, [logout, navigate]);

  const layoutStyle = useMemo(
    () =>
      ({
        "--sidebar-width": sidebarCollapsed ? "4rem" : "16rem",
        "--sidebar-gap": "1rem",
      }) as CSSProperties,
    [sidebarCollapsed],
  );

  return (
    <div className="flex min-h-screen w-full flex-col bg-background md:flex-row" style={layoutStyle}>
      <ChangePasswordModal open={!!profile?.must_change_password} />
      <OnboardingGate />
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((s) => !s)}
        onRequestLogout={requestLogout}
        onRequestUpgrade={requestUpgrade}
      />
      {/* Header mobile: full width no topo; em md fica oculto (sidebar fixa no lugar) */}
      <header className="sticky top-0 z-30 flex h-[calc(3.5rem+var(--safe-top,0px))] w-full shrink-0 items-center gap-4 border-b bg-background px-4 pt-[var(--safe-top,0px)] md:hidden">
        <MobileNavSheet
          open={sheetOpen}
          onOpenChange={setSheetOpen}
          onRequestLogout={requestLogout}
          onRequestUpgrade={requestUpgrade}
        />
        <img src="/logo-v5.png" alt="NavalhIA" className="h-7 w-7 object-contain" />
        {mobileTitle ? (
          <span className="truncate font-display text-lg font-semibold text-foreground">{mobileTitle}</span>
        ) : (
          <span className="font-bold text-foreground">NavalhIA</span>
        )}
      </header>
      <main
        className={cn(
          "flex-1 min-w-0 w-full pl-0 min-h-0",
          "md:pl-[calc(var(--sidebar-width)+var(--sidebar-gap))]",
          "transition-[padding-left] duration-200 ease-in-out motion-reduce:transition-none",
        )}
      >
        <div className="w-full p-4 pb-[calc(var(--mobile-bottom-nav-h,3.5rem)+2.5rem+env(safe-area-inset-bottom))] md:py-8 md:pr-8 md:pl-0 md:pb-8">
          {profile?.billing_alert && (
            <div
              role="alert"
              className={cn(
                "mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-3 text-sm",
                profile.billing_alert.level === "blocked"
                  ? "border-destructive/40 bg-destructive/10 text-destructive"
                  : "border-yellow-500/40 bg-yellow-500/10 text-yellow-600",
              )}
            >
              <span>{profile.billing_alert.message}</span>
              <a href="/app/planos" className="font-medium underline underline-offset-2">Ver plano e pagamento</a>
            </div>
          )}
          <AiUsageAlertBadge />
          <MobilePageTitleProvider value={mobileTitleValue}>{children}</MobilePageTitleProvider>
        </div>
      </main>
      <MobileBottomNav onOpenMenu={() => setSheetOpen(true)} />
      <AccountCheckoutModal open={checkoutOpen} onOpenChange={setCheckoutOpen} initialPlan="pro" />
      <ConfirmDialog
        open={logoutConfirmOpen}
        onOpenChange={setLogoutConfirmOpen}
        title="Sair da conta"
        description="Tem certeza que deseja sair? Você precisará fazer login novamente para acessar o painel."
        confirmLabel="Sair"
        cancelLabel="Cancelar"
        variant="destructive"
        onConfirm={handleLogout}
      />
    </div>
  );
}

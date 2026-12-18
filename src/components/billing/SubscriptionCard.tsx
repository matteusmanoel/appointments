import { Check, CreditCard, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { BILLING_PLANS } from "@/lib/billing-plans";
import type { BillingPlan } from "@/lib/api";

export type BillingAlert = { level: "grace" | "blocked"; message: string; ends_at: string | null } | null | undefined;

export const PLAN_BENEFITS: Record<BillingPlan, string[]> = {
  essential: ["Painel de gestão", "Link público de agendamento", "Agenda e clientes", "Relatórios básicos"],
  pro: ["Tudo do Essencial", "Assistente de IA no WhatsApp", "Lembretes automáticos", "Follow-ups de retorno"],
  premium: ["Tudo do Profissional", "Várias unidades", "Números extras de WhatsApp", "Atendimento prioritário"],
};

type Status = { label: string; className: string };

export function subscriptionStatus(alert: BillingAlert): Status {
  if (alert?.level === "blocked") return { label: "Bloqueada", className: "border-destructive/40 bg-destructive/15 text-destructive" };
  if (alert?.level === "grace") return { label: "Pagamento pendente", className: "border-amber-500/40 bg-amber-500/15 text-amber-400" };
  return { label: "Ativa", className: "border-emerald-500/40 bg-emerald-500/15 text-emerald-400" };
}

interface Props {
  plan?: BillingPlan;
  billingAlert?: BillingAlert;
  portalLoading?: boolean;
  onManage: () => void;
  onUpgrade: () => void;
}

export function SubscriptionCard({ plan = "essential", billingAlert, portalLoading, onManage, onUpgrade }: Props) {
  const meta = BILLING_PLANS.find((p) => p.id === plan) ?? BILLING_PLANS[0];
  const status = subscriptionStatus(billingAlert);
  const isPremium = plan === "premium";

  return (
    <section
      data-testid="subscription-card"
      className="mb-6 rounded-2xl bg-gradient-to-br from-primary/15 via-card to-card p-4 ring-1 ring-primary/30 shadow-lg shadow-primary/10 transition-transform duration-200 animate-fade-in motion-reduce:animate-none motion-reduce:transition-none sm:p-5 hover:-translate-y-0.5 motion-reduce:hover:translate-y-0"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Seu plano</p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-bold text-foreground" data-testid="subscription-plan-name">{meta.label}</h2>
            <Badge variant="outline" data-testid="subscription-status" className={status.className}>{status.label}</Badge>
          </div>
          <p className="mt-1 text-lg font-semibold text-primary" data-testid="subscription-price">{meta.price}</p>
          {billingAlert?.message && <p className="mt-1 text-sm text-muted-foreground">{billingAlert.message}</p>}
        </div>
        <div className="flex flex-col gap-2 sm:w-auto sm:flex-row">
          <Button
            type="button"
            data-testid="manage-subscription"
            onClick={onManage}
            disabled={portalLoading}
            className="w-full sm:w-auto"
          >
            <CreditCard className="mr-2 h-4 w-4" />
            {portalLoading ? "Abrindo..." : "Gerenciar assinatura"}
          </Button>
          {!isPremium && (
            <Button type="button" variant="outline" data-testid="upgrade-plan" onClick={onUpgrade} className="w-full border-primary/40 sm:w-auto">
              <Sparkles className="mr-2 h-4 w-4" />
              {plan === "essential" ? "Fazer upgrade" : "Trocar de plano"}
            </Button>
          )}
        </div>
      </div>
      <ul className="mt-4 grid grid-cols-1 gap-1.5 text-sm text-foreground/90 sm:grid-cols-2">
        {PLAN_BENEFITS[plan].map((b) => (
          <li key={b} className="flex items-center gap-2">
            <Check className="h-4 w-4 shrink-0 text-primary" />
            {b}
          </li>
        ))}
      </ul>
    </section>
  );
}

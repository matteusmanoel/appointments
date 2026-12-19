import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Sparkles, CheckCircle2, Circle, Settings, Scissors, Users, MessageCircle, Lock } from "lucide-react";
import { hasPro } from "@/lib/plan";
import type { Profile } from "@/contexts/AuthContext";
import { AccountCheckoutModal } from "@/components/CheckoutModal";
import { confirmHours, hoursStepDone, summarizeBusinessHours } from "@/lib/business-hours-setup";

type SetupChecklistProps = {
  profile: Profile | null;
  barbershop: { id?: string; name?: string; business_hours?: unknown; slug?: string | null } | null | undefined;
  servicesCount: number;
  barbersCount: number;
  whatsappConnected: boolean;
  loading?: boolean;
  error?: boolean;
};

function hasBusinessHours(bh: unknown): boolean {
  if (!bh || typeof bh !== "object") return false;
  const o = bh as Record<string, unknown>;
  const days = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  return days.some((d) => {
    const day = o[d];
    return day && typeof day === "object" && "start" in (day as object) && "end" in (day as object);
  });
}

export function SetupChecklist({
  profile,
  barbershop,
  servicesCount,
  barbersCount,
  whatsappConnected,
  loading,
  error,
}: SetupChecklistProps) {
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [, forceRender] = useState(0);

  const completeKey = `navalhia_setup_complete_${barbershop?.id ?? profile?.barbershop_id ?? ""}`;
  const hasId = !!(barbershop?.id ?? profile?.barbershop_id);
  const dataReady = !loading && !error;

  const configDone =
    !!barbershop?.name?.trim() &&
    hasBusinessHours(barbershop.business_hours) &&
    hoursStepDone(barbershop.business_hours, barbershop.id) &&
    !!barbershop?.slug?.trim();
  const hoursSummary = summarizeBusinessHours(barbershop?.business_hours);
  const servicesDone = servicesCount >= 1;
  const barbersDone = barbersCount >= 1;
  const isPro = hasPro(profile);
  /** Essential: WhatsApp IA é upgrade — nunca conta como "concluído" no checklist. */
  const whatsappDone = isPro && whatsappConnected;
  const allDone = configDone && servicesDone && barbersDone && whatsappDone;

  useEffect(() => {
    if (!dataReady || !hasId) return;
    try {
      if (allDone) localStorage.setItem(completeKey, "1");
      else localStorage.removeItem(completeKey);
    } catch {
      /* storage indisponível */
    }
  }, [dataReady, hasId, allDone, completeKey]);

  /** Sem skeleton: só renderiza quando os dados confirmam itens pendentes (evita flash e layout shift). */
  if (loading) return null;

  if (error) {
    return (
      <div className="mb-6 rounded-lg border border-amber-500/50 bg-amber-500/10 p-4">
        <p className="text-sm text-amber-700 dark:text-amber-400 mb-2">
          Não foi possível carregar o status do setup.
        </p>
        <Link to="/app/configuracoes" className="inline-flex min-h-10 items-center text-sm font-medium text-primary hover:underline">
          Configurar manualmente →
        </Link>
      </div>
    );
  }

  if (allDone) return null;

  const steps = [
    {
      done: configDone,
      label: "Definir horário de funcionamento, nome e link de agendamento",
      to: "/app/configuracoes?open=hours",
      icon: Settings,
    },
    {
      done: servicesDone,
      label: "Pelo menos 1 serviço cadastrado",
      to: "/app/servicos",
      icon: Scissors,
    },
    {
      done: barbersDone,
      label: "Pelo menos 1 barbeiro cadastrado",
      to: "/app/barbeiros",
      icon: Users,
    },
    {
      done: whatsappDone,
      label: "Conectar WhatsApp (recepcionista 24h)",
      to: "/app/configuracoes?secao=whatsapp&step=connect",
      icon: MessageCircle,
      proOnly: true,
      isPro,
    },
  ];

  return (
    <div className="mb-6 rounded-lg border border-primary/30 bg-primary/5 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium">Complete seu setup para começar a receber agendamentos</h2>
        <Link
          to="/app/onboarding-inicial"
          className="inline-flex min-h-10 items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          <Sparkles className="h-3.5 w-3.5" />
          Configurar com assistente
        </Link>
      </div>
      <ul className="space-y-2">
        {steps.map((step) => {
          const Icon = step.icon;
          const isProOnly = "proOnly" in step && step.proOnly && !step.isPro;
          return (
            <li key={step.label} className="flex items-center gap-2 text-sm">
              {step.done ? (
                <CheckCircle2 className="h-4 w-4 text-green-600 dark:text-green-400 shrink-0" />
              ) : isProOnly ? (
                <Lock className="h-4 w-4 text-muted-foreground shrink-0" />
              ) : (
                <Circle className="h-4 w-4 text-muted-foreground shrink-0" />
              )}
              {step.done ? (
                <span className="text-muted-foreground line-through">{step.label}</span>
              ) : isProOnly ? (
                <button
                  type="button"
                  onClick={() => setCheckoutOpen(true)}
                  className="flex min-h-10 items-center gap-1.5 text-primary hover:underline font-medium"
                >
                  <Icon className="h-4 w-4" />
                  {step.label} (Plano Profissional) →
                </button>
              ) : (
                <Link
                  to={step.to}
                  className="flex min-h-10 items-center gap-1.5 text-primary hover:underline font-medium"
                >
                  <Icon className="h-4 w-4" />
                  {step.label} →
                </Link>
              )}
              {step.to === "/app/configuracoes?open=hours" && !step.done && hoursSummary && (
                <span className="ml-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  Hoje: {hoursSummary}.
                  <button
                    type="button"
                    className="inline-flex min-h-10 items-center font-medium text-primary hover:underline"
                    onClick={() => {
                      confirmHours(barbershop?.id);
                      forceRender((n) => n + 1);
                    }}
                  >
                    Está certo, confirmar
                  </button>
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <AccountCheckoutModal open={checkoutOpen} onOpenChange={setCheckoutOpen} initialPlan="pro" />
    </div>
  );
}

import { useState, useMemo, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { loadStripe } from "@stripe/stripe-js";
import {
  EmbeddedCheckoutProvider,
  EmbeddedCheckout,
} from "@stripe/react-stripe-js";
import { ArrowLeft, CheckCircle2, SendHorizontal, X } from "lucide-react";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { formatPhoneAsTyped } from "@/lib/input-masks";
import { billingApi, barbershopsApi, type BillingPlan } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { BILLING_PLANS } from "@/lib/billing-plans";
import { CheckoutErrorAlert } from "@/components/CheckoutErrorAlert";
import { checkoutErrorMessage } from "@/lib/checkout-validation";
import { CANCELLATION_PATH, PRIVACY_PATH, TERMS_PATH } from "@/lib/support-contact";
import {
  WHATSAPP_RISK_CHECKBOX_AFTER,
  WHATSAPP_RISK_CHECKBOX_BEFORE,
  WHATSAPP_RISK_CHECKBOX_LINK,
  WHATSAPP_RISK_NOTICE_VERSION,
  WHATSAPP_RISK_REQUIRED_MESSAGE,
  WHATSAPP_RISK_TERMS_URL,
} from "@/lib/whatsapp-risk-notice";
import { cn } from "@/lib/utils";
import { trackInitiateCheckout } from "@/lib/tracking";
import { getUtmForCheckout } from "@/lib/utm";
import { InfoHint } from "@/components/InfoHint";
import { TooltipProvider } from "@/components/ui/tooltip";

const STRIPE_PK = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY || "";

const STEPS = [
  {
    id: "email",
    label: "E-mail",
    question: "Qual é o seu e-mail?",
    incentive: "O acesso chega neste e-mail.",
    hint: "É o e-mail da conta. Você entra no painel com ele.",
  },
  {
    id: "phone",
    label: "Telefone",
    question: "Qual é o seu telefone?",
    incentive: "DDD + número.",
    hint: "Usamos só no onboarding da barbearia.",
  },
  {
    id: "name",
    label: "Barbearia",
    question: "Qual é o nome da barbearia?",
    incentive: "Aparece no link e no painel.",
    hint: "Pode ser o nome que o cliente já conhece.",
  },
  {
    id: "plan",
    label: "Plano",
    question: "Selecione o plano.",
    incentive: "Sem fidelidade. Cancele quando quiser.",
    hint: "O Profissional inclui o atendente de WhatsApp 24h.",
  },
] as const;

function httpStatus(err: unknown): number | null {
  if (!err || typeof err !== "object" || !("status" in err)) return null;
  const status = (err as { status?: unknown }).status;
  return typeof status === "number" ? status : null;
}

function BackButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-label="Voltar"
      onClick={onClick}
      disabled={disabled}
      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-white/15 text-white/80 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-50"
    >
      <ArrowLeft className="h-5 w-5" />
    </button>
  );
}

const PLAN_FEATURES: Record<BillingPlan, string[]> = {
  essential: ["Painel e link de agendamento", "Barbeiros sem limite de cadastro", "Cliente agenda online 24h", "Sem atendente de WhatsApp"],
  pro: ["Tudo do Essencial", "Atendente de WhatsApp 24h", "Lembretes 24h e 2h antes", "1 número", "3.000 respostas de IA por mês"],
  premium: ["Tudo do Profissional", "Tom personalizado da sua barbearia", "Várias unidades", "Prioridade no suporte", "1 número por unidade", "6.000 respostas de IA por mês"],
};

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function phoneDigits(value: string): string {
  return value.replace(/\D/g, "");
}

function AdvanceButton({
  typed,
  ready,
  onAdvance,
}: {
  typed: boolean;
  ready: boolean;
  onAdvance: () => void;
}) {
  return (
    <button
      type="button"
      aria-label="Avançar"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onAdvance}
      className={cn(
        "absolute right-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-white transition-colors",
        ready
          ? "checkout-send-pulse bg-primary shadow-[0_0_20px_hsl(239_84%_62%/0.7)]"
          : typed
            ? "bg-primary shadow-[0_0_16px_hsl(239_84%_62%/0.55)]"
            : "bg-white/10 text-white/35",
      )}
    >
      <SendHorizontal className="h-5 w-5" />
    </button>
  );
}


/** Conta já autenticada no painel: e-mail, telefone e nome não são perguntados de novo. */
export type CheckoutAccount = {
  email: string;
  phone: string;
  barbershopName: string;
  currentPlan: BillingPlan;
  /** Nome e telefone da barbearia ainda estão carregando. */
  loading?: boolean;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** When opening for upgrade from Essential, pass "pro" to preselect Profissional. */
  initialPlan?: BillingPlan;
  /** Preenchido no painel admin. A landing e o login continuam no cadastro completo. */
  account?: CheckoutAccount;
};

export function CheckoutModal({ open, onOpenChange, initialPlan = "pro", account }: Props) {
  const stripePromise = useMemo(
    () => (open && STRIPE_PK ? loadStripe(STRIPE_PK) : null),
    [open],
  );
  const [view, setView] = useState<"form" | "embedded">("form");
  const [stepIndex, setStepIndex] = useState(0);
  const [slideDir, setSlideDir] = useState<"next" | "prev">("next");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [plan, setPlan] = useState<BillingPlan>(initialPlan);
  const selectedPlanMeta = BILLING_PLANS.find((p) => p.id === plan);
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [barbershopName, setBarbershopName] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [riskAccepted, setRiskAccepted] = useState(false);
  const [riskNudge, setRiskNudge] = useState(0);
  const [accountExists, setAccountExists] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const identity = {
    email: account && isValidEmail(account.email) ? account.email.trim() : email,
    phone: account && phoneDigits(account.phone).length >= 10 ? account.phone.trim() : phone,
    name: account && account.barbershopName.trim() ? account.barbershopName.trim() : barbershopName,
  };
  const accountSkipsIdentity =
    !!account &&
    (account.loading ||
      (isValidEmail(identity.email) &&
        phoneDigits(identity.phone).length >= 10 &&
        identity.name.trim().length > 0));
  const steps = account
    ? accountSkipsIdentity
      ? [STEPS[3]]
      : [
          ...(!isValidEmail(identity.email) ? [STEPS[0]] : []),
          ...(phoneDigits(identity.phone).length < 10 ? [STEPS[1]] : []),
          ...(!identity.name.trim() ? [STEPS[2]] : []),
          STEPS[3],
        ]
    : STEPS;
  const safeIndex = Math.min(stepIndex, Math.max(steps.length - 1, 0));
  const step = steps[safeIndex];
  const progress = ((safeIndex + 1) / steps.length) * 100;
  const onCurrentPlan = !!account && plan === account.currentPlan;

  const validateStepId = (id: (typeof STEPS)[number]["id"]): string => {
    if (id === "email") {
      if (!identity.email.trim()) return "E-mail é obrigatório";
      if (!isValidEmail(identity.email)) return "E-mail inválido";
    }
    if (id === "phone") {
      const ph = phoneDigits(identity.phone);
      if (!ph) return "Telefone é obrigatório";
      if (ph.length < 10) return "Telefone deve ter pelo menos 10 dígitos";
    }
    if (id === "name" && !identity.name.trim()) return "Nome é obrigatório";
    return "";
  };

  const goNext = () => {
    const message = validateStepId(step.id);
    setFieldError(message);
    if (message) {
      inputRef.current?.focus();
      return;
    }
    if (safeIndex >= steps.length - 1) return;
    setSlideDir("next");
    setStepIndex(safeIndex + 1);
  };

  const goBack = () => {
    if (stepIndex === 0 || loading) return;
    setFieldError("");
    setError(null);
    setSlideDir("prev");
    setStepIndex((i) => i - 1);
  };

  const startCheckout = async () => {
    if (account?.loading || onCurrentPlan) return;
    for (let i = 0; i < steps.length - 1; i += 1) {
      const message = validateStepId(steps[i].id);
      if (message) {
        setFieldError(message);
        setSlideDir(i < safeIndex ? "prev" : "next");
        setStepIndex(i);
        return;
      }
    }
    if (!riskAccepted) {
      setFieldError(WHATSAPP_RISK_REQUIRED_MESSAGE);
      setRiskNudge((n) => n + 1);
      document.getElementById("whatsapp_risk")?.focus();
      return;
    }
    setError(null);
    setAccountExists(false);
    setLoading(true);
    const body = {
      barbershop_name: identity.name.trim(),
      phone: identity.phone.trim(),
      email: identity.email.trim(),
      plan,
      whatsapp_risk_accepted: true as const,
      whatsapp_risk_notice_version: WHATSAPP_RISK_NOTICE_VERSION,
      ...getUtmForCheckout(),
    };
    trackInitiateCheckout(plan);
    try {
      if (STRIPE_PK && stripePromise) {
        const { client_secret } = await billingApi.createEmbeddedCheckout(body);
        setClientSecret(client_secret);
        setView("embedded");
      } else {
        const { url } = await billingApi.createCheckout(body);
        window.location.href = url;
      }
    } catch (err) {
      setAccountExists(httpStatus(err) === 409);
      setError(checkoutErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (safeIndex < steps.length - 1) {
      goNext();
      return;
    }
    void startCheckout();
  };

  const handleFallbackRedirect = async () => {
    setError(null);
    setAccountExists(false);
    if (!riskAccepted) {
      setError(WHATSAPP_RISK_REQUIRED_MESSAGE);
      return;
    }
    setLoading(true);
    try {
      trackInitiateCheckout(plan);
      const { url } = await billingApi.createCheckout({
        barbershop_name: identity.name.trim(),
        phone: identity.phone.trim(),
        email: identity.email.trim(),
        plan,
        whatsapp_risk_accepted: true,
        whatsapp_risk_notice_version: WHATSAPP_RISK_NOTICE_VERSION,
        ...getUtmForCheckout(),
      });
      window.location.href = url;
    } catch (err) {
      setAccountExists(httpStatus(err) === 409);
      setError(checkoutErrorMessage(err));
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) {
      setView("form");
      setClientSecret(null);
      setError(null);
      setAccountExists(false);
      setFieldError("");
      setRiskAccepted(false);
      setRiskNudge(0);
      setStepIndex(0);
      setSlideDir("next");
    } else {
      setPlan(initialPlan);
      setStepIndex(0);
      setSlideDir("next");
    }
  }, [open, initialPlan]);

  useEffect(() => {
    if (!open || view !== "form" || step.id === "plan") return;
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open, view, step.id]);

  // No celular o teclado cobre o rodapé se o diálogo ficar em 100dvh do layout.
  // A altura visível (visualViewport) mantém "Continuar" acima do teclado.
  useEffect(() => {
    if (!open) return;
    const vv = window.visualViewport;
    const apply = () => {
      const el = document.querySelector<HTMLElement>("[data-checkout-shell]");
      if (!el) return;
      const mobile = window.innerWidth < 768 && !!vv;
      const top = mobile ? `${vv.offsetTop}px` : "";
      const height = mobile ? `${vv.height}px` : "";
      if (el.style.top === top && el.style.height === height && el.style.maxHeight === height) return;
      el.style.top = top;
      el.style.height = height;
      el.style.maxHeight = height;
    };
    apply();
    vv?.addEventListener("resize", apply);
    vv?.addEventListener("scroll", apply);
    window.addEventListener("resize", apply);
    return () => {
      vv?.removeEventListener("resize", apply);
      vv?.removeEventListener("scroll", apply);
      window.removeEventListener("resize", apply);
      const el = document.querySelector<HTMLElement>("[data-checkout-shell]");
      if (el) {
        el.style.top = "";
        el.style.height = "";
        el.style.maxHeight = "";
      }
    };
  }, [open, view]);

  useEffect(() => {
    const row = document.getElementById("whatsapp_risk_row");
    if (!row) return;
    row.classList.remove("checkout-risk-shake");
    if (fieldError !== WHATSAPP_RISK_REQUIRED_MESSAGE) return;
    void row.offsetWidth;
    row.classList.add("checkout-risk-shake");
  }, [riskNudge, fieldError]);

  const loginHint = accountExists ? (
    <Link to="/login" className="mt-2 inline-flex text-sm font-semibold text-primary underline underline-offset-2">
      Fazer login
    </Link>
  ) : null;

  return (
    <TooltipProvider delayDuration={200}>
    <Dialog
      open={open}
      onOpenChange={(o) => (!loading ? onOpenChange(o) : undefined)}
    >
      <DialogContent
        data-checkout-shell
        keyboardMode="fill"
        hideClose
        className={
          view === "embedded"
            ? "left-0 top-0 flex h-[100dvh] max-h-[100dvh] w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-white/10 bg-[#0e0e0e] p-0 text-white sm:max-w-none sm:p-0 sm:rounded-none md:left-1/2 md:top-1/2 md:h-[min(920px,94dvh)] md:max-h-[94dvh] md:w-full md:max-w-4xl md:translate-x-[-50%] md:translate-y-[-50%] md:rounded-2xl [&>button:not([data-checkout-close])]:hidden"
            : cn(
                "left-0 top-0 flex h-[100dvh] max-h-[100dvh] w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-white/10 bg-[#0e0e0e] p-0 text-white shadow-[0_0_80px_hsl(239_84%_62%/0.22)] md:left-1/2 md:top-1/2 md:h-[min(900px,94dvh)] md:max-h-[94dvh] md:w-full md:max-w-5xl md:translate-x-[-50%] md:translate-y-[-50%] md:rounded-2xl [&>button:not([data-checkout-close])]:hidden",
              )
        }
        onPointerDownOutside={(e) => loading && e.preventDefault()}
        onEscapeKeyDown={() => !loading && onOpenChange(false)}
      >
        <DialogClose
          data-checkout-close
          aria-label="Fechar"
          className="absolute right-3 top-2 z-20 flex h-11 w-11 items-center justify-center rounded-full bg-[#0e0e0e]/80 text-white/70 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 disabled:pointer-events-none disabled:opacity-50 md:right-5 md:top-4"
        >
          <X className="h-5 w-5" aria-hidden />
        </DialogClose>
        {view === "form" ? (
          <form onSubmit={handleFormSubmit} className="flex min-h-0 flex-1 flex-col">
            <div
              className="h-1 w-full shrink-0 bg-white/10"
              role="progressbar"
              aria-valuemin={1}
              aria-valuemax={steps.length}
              aria-valuenow={safeIndex + 1}
              aria-label="Progresso do checkout"
              data-testid="checkout-progress"
            >
              <div
                className="checkout-progress-fill h-full bg-gradient-to-r from-primary to-violet-400"
                style={{ width: `${progress}%` }}
              />
            </div>
            <div className={cn("flex items-center gap-3 px-6 pr-14 pt-5", step.id === "plan" && "max-md:hidden")}>
              <img
                src="/logo-v5.png"
                alt=""
                className="h-8 w-8 shrink-0 object-contain"
                aria-hidden
              />
              <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-white/70">
                {account ? "Seu plano" : "Assinar NavalhIA"}
              </p>
            </div>

            <div
              className={cn(
                "min-h-0 flex-1 overflow-x-hidden px-6",
                step.id === "plan"
                  ? "overflow-y-auto pb-2 pt-4 md:py-4"
                  : "flex flex-col justify-center overflow-y-auto py-4",
              )}
            >
              <div
                key={step.id}
                className={cn(
                  slideDir === "next" ? "checkout-step-next" : "checkout-step-prev",
                  step.id === "plan" && "md:flex md:min-h-0 md:flex-1 md:flex-col",
                )}
              >
                <DialogHeader
                  data-testid="checkout-step-header"
                  className={cn("mb-5 space-y-2 text-left", step.id === "plan" && "max-md:mb-3 max-md:space-y-1 max-md:pr-12")}
                >
                  <DialogTitle
                    className={cn(
                      "font-display font-bold leading-tight text-white sm:text-3xl",
                      step.id === "plan" ? "text-xl md:text-2xl" : "text-2xl",
                    )}
                  >
                    {step.question}
                  </DialogTitle>
                  <div className="flex items-center gap-1.5">
                    <DialogDescription className="text-sm text-white/55">
                      {account && step.id === "plan"
                        ? "O plano em uso está marcado."
                        : step.incentive}
                    </DialogDescription>
                    <InfoHint text={account && step.id === "plan" ? "Escolha outro plano para alterar a assinatura." : step.hint} />
                  </div>
                </DialogHeader>
                {step.id === "email" && (
                  <div className="space-y-2">
                    <Label htmlFor="checkout-email" className="sr-only">
                      E-mail
                    </Label>
                    <div className="relative">
                    <Input
                      ref={inputRef}
                      id="checkout-email"
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      placeholder="seu@email.com"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        setFieldError("");
                      }}
                      aria-invalid={!!fieldError}
                      className="h-14 rounded-xl border-white/15 bg-white/5 px-4 pr-16 text-lg text-white placeholder:text-white/30 focus-visible:ring-primary focus-visible:ring-offset-0 md:text-lg"
                    />
                    <AdvanceButton
                      typed={email.trim().length > 0}
                      ready={validateStepId("email") === ""}
                      onAdvance={goNext}
                    />
                    </div>
                  </div>
                )}

                {step.id === "phone" && (
                  <div className="space-y-2">
                    <Label htmlFor="checkout-phone" className="sr-only">
                      Telefone
                    </Label>
                    <div className="relative">
                    <Input
                      ref={inputRef}
                      id="checkout-phone"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      placeholder="(11) 98765-4321"
                      value={phone}
                      onChange={(e) => {
                        setPhone(formatPhoneAsTyped(e.target.value));
                        setFieldError("");
                      }}
                      aria-invalid={!!fieldError}
                      className="h-14 rounded-xl border-white/15 bg-white/5 px-4 pr-16 text-lg text-white placeholder:text-white/30 focus-visible:ring-primary focus-visible:ring-offset-0 md:text-lg"
                    />
                    <AdvanceButton
                      typed={phoneDigits(phone).length > 0}
                      ready={validateStepId("phone") === ""}
                      onAdvance={goNext}
                    />
                    </div>
                  </div>
                )}

                {step.id === "name" && (
                  <div className="space-y-2">
                    <Label htmlFor="checkout-name" className="sr-only">
                      Nome da barbearia
                    </Label>
                    <div className="relative">
                    <Input
                      ref={inputRef}
                      id="checkout-name"
                      autoComplete="organization"
                      placeholder="Ex.: Navalha do João"
                      value={barbershopName}
                      onChange={(e) => {
                        setBarbershopName(e.target.value);
                        setFieldError("");
                      }}
                      aria-invalid={!!fieldError}
                      className="h-14 rounded-xl border-white/15 bg-white/5 px-4 pr-16 text-lg text-white placeholder:text-white/30 focus-visible:ring-primary focus-visible:ring-offset-0 md:text-lg"
                    />
                    <AdvanceButton
                      typed={barbershopName.trim().length > 0}
                      ready={validateStepId("name") === ""}
                      onAdvance={goNext}
                    />
                    </div>
                  </div>
                )}

                {step.id === "plan" && (
                  <div role="radiogroup" aria-label="Plano" className="grid grid-cols-1 content-start gap-3 pb-1 md:min-h-0 md:flex-1 md:grid-cols-3 md:grid-rows-1 md:gap-4 md:pt-4">
                    {BILLING_PLANS.map((p) => {
                      const selected = plan === p.id;
                      const featured = p.id === "pro";
                      const isCurrent = account?.currentPlan === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          onClick={() => setPlan(p.id)}
                          className={cn(
                            "relative flex w-full rounded-2xl p-1 text-left transition-all duration-200 md:h-full md:min-h-0 md:pr-5",
                            selected
                              ? "bg-gradient-to-b from-primary via-violet-500 to-violet-300 shadow-[0_0_40px_hsl(262_83%_58%/0.6)]"
                              : "bg-white/10 hover:bg-white/20",
                            featured && !selected && "shadow-[0_0_32px_hsl(239_84%_62%/0.4)]",
                          )}
                        >
                          {featured && (
                            <span className="absolute left-4 top-3 z-10 rounded-full bg-primary px-3 py-0.5 text-[10px] font-semibold text-white shadow-[0_0_16px_hsl(239_84%_62%/0.5)] md:-top-2.5">
                              Recomendado
                            </span>
                          )}
                          <span
                            className={cn(
                              "flex w-full min-w-0 flex-col gap-2 rounded-2xl px-4 py-3 md:h-full md:min-h-0 md:gap-3 md:overflow-hidden md:px-5 md:py-5",
                              featured ? "pt-8 pb-3 md:pt-5" : "py-3",
                              selected
                                ? "bg-gradient-to-b from-[#2a2158] via-[#1a1630] to-[#12101c]"
                                : featured
                                  ? "bg-gradient-to-b from-[#16162e] to-[#101014]"
                                  : "bg-[#101014]",
                            )}
                          >
                            <span className="flex flex-col items-start gap-1">
                              <span className="flex flex-wrap items-center gap-2">
                                <span className="font-display text-xl font-bold leading-tight text-white md:text-2xl">{p.label}</span>
                                {isCurrent && (
                                  <span className="rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
                                    Plano atual
                                  </span>
                                )}
                              </span>
                              <span className="font-display text-xl font-bold leading-tight text-white md:text-2xl">{p.price}</span>
                            </span>
                            <span className="hidden text-sm text-white/40 md:block">{p.desc}</span>
                            <span className="mt-1 flex flex-col gap-1.5">
                              {PLAN_FEATURES[p.id].map((feature) => (
                                <span key={feature} className="flex items-start gap-2 text-[13px] leading-snug text-white/80 md:text-base">
                                  <CheckCircle2 className={cn("mt-0.5 h-4 w-4 shrink-0 md:h-5 md:w-5", selected ? "text-primary" : "text-primary/70")} />
                                  {feature}
                                </span>
                              ))}
                            </span>
                            {selected && (
                              <span className="mt-auto hidden text-xs font-medium uppercase tracking-wider text-primary md:block">
                                Selecionado
                              </span>
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {fieldError && fieldError !== WHATSAPP_RISK_REQUIRED_MESSAGE && (
                  <p className="mt-2 text-center text-sm text-red-400" role="alert">
                    {fieldError}
                  </p>
                )}
                {error && step.id !== "plan" && (
                  <div className="mt-2 text-center">
                    <CheckoutErrorAlert message={error} />
                    {loginHint}
                  </div>
                )}
              </div>
            </div>

            {step.id === "plan" ? (
              <footer className="shrink-0 space-y-1 border-t border-white/10 px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:space-y-3 md:px-6 md:py-3">
                <div
                  id="whatsapp_risk_row"
                  data-testid="whatsapp-risk-notice"
                  className="flex items-start gap-2.5"
                >
                  <Checkbox
                    id="whatsapp_risk"
                    checked={riskAccepted}
                    onCheckedChange={(v) => {
                      setRiskAccepted(v === true);
                      setFieldError("");
                    }}
                    aria-describedby="whatsapp_risk_text"
                    className="mt-0.5 h-5 w-5 shrink-0 border-white/30 data-[state=checked]:bg-primary data-[state=checked]:text-white"
                  />
                  <p id="whatsapp_risk_text" className="text-[11px] font-normal leading-snug text-white/70 md:text-xs md:leading-relaxed">
                    <button
                      type="button"
                      className="text-left"
                      onClick={() => {
                        setRiskAccepted((accepted) => !accepted);
                        setFieldError("");
                      }}
                    >
                      {WHATSAPP_RISK_CHECKBOX_BEFORE.trimEnd()}
                    </button>
                    {" "}
                    <a
                      href={WHATSAPP_RISK_TERMS_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-primary hover:underline"
                    >
                      {WHATSAPP_RISK_CHECKBOX_LINK}
                    </a>
                    {" "}
                    <button
                      type="button"
                      className="text-left"
                      onClick={() => {
                        setRiskAccepted((accepted) => !accepted);
                        setFieldError("");
                      }}
                    >
                      {WHATSAPP_RISK_CHECKBOX_AFTER.trimStart()}
                    </button>
                  </p>
                </div>
                {fieldError === WHATSAPP_RISK_REQUIRED_MESSAGE && (
                  <p className="text-xs text-red-400" role="alert">
                    {WHATSAPP_RISK_REQUIRED_MESSAGE}
                  </p>
                )}
                <p className="text-[10px] leading-tight text-white/40 md:text-xs md:text-white/50">
                  <a href={TERMS_PATH} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4 hover:text-white">
                    Termos de Uso
                  </a>
                  {" · "}
                  <a href={PRIVACY_PATH} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4 hover:text-white">
                    Política de Privacidade
                  </a>
                  {" · "}
                  <a href={CANCELLATION_PATH} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4 hover:text-white">
                    Cancelamento e reembolso
                  </a>
                </p>
                {error && (
                  <div>
                    <CheckoutErrorAlert message={error} />
                    {loginHint}
                  </div>
                )}
                <div className="flex items-center gap-3">
                  {safeIndex > 0 && <BackButton onClick={goBack} disabled={loading} />}
                  <button
                    type="submit"
                    disabled={loading || !!account?.loading || onCurrentPlan}
                    className="lp-shimmer relative min-h-11 flex-1 overflow-hidden rounded-xl bg-primary py-2.5 text-sm font-semibold text-white md:min-h-12 md:py-3 shadow-[0_0_28px_hsl(239_84%_62%/0.55),0_0_0_1px_hsl(270_80%_72%/0.95)] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <span className="absolute inset-0 bg-gradient-to-r from-primary to-violet-500" />
                    <span className="relative z-10">
                      {loading
                        ? "Preparando..."
                        : account?.loading
                          ? "Carregando..."
                          : onCurrentPlan
                            ? "Plano atual"
                            : "Ir para pagamento"}
                    </span>
                  </button>
                </div>
              </footer>
            ) : (
              <footer className="shrink-0 border-t border-white/10 px-6 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
                <div className="flex items-center gap-3">
                  {safeIndex > 0 && <BackButton onClick={goBack} disabled={loading} />}
                  <button
                    type="submit"
                    data-testid="checkout-continue"
                    disabled={loading}
                    className="lp-shimmer relative min-h-12 flex-1 overflow-hidden rounded-xl bg-primary py-3 text-sm font-semibold text-white shadow-[0_0_20px_hsl(239_84%_62%/0.4)] transition-all duration-300 hover:shadow-[0_0_48px_hsl(239_84%_62%/0.7)] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <span className="relative z-10">{loading ? "Preparando..." : "Continuar"}</span>
                  </button>
                </div>
              </footer>
            )}
          </form>
        ) : clientSecret && stripePromise ? (
          <div className="flex min-h-0 flex-1 flex-col md:flex-row">
            <div
              className="hidden md:flex md:w-56 lg:w-64 shrink-0 flex-col items-center justify-center gap-4 px-6 py-8 text-center"
              style={{ backgroundColor: "#1a1a1a" }}
            >
              <img
                src="/navalhia-logo-header.png"
                alt="NavalhIA"
                className="w-full max-w-[180px] h-auto object-contain"
              />
              <p className="text-xs text-white/80 font-medium tracking-wide">
                Agende. Automatize. Cresça.
              </p>
            </div>
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              <div className="flex shrink-0 items-center gap-2 border-b border-white/10 px-4 py-3 pr-12 md:hidden">
                <img src="/logo-v5.png" alt="" className="h-8 w-8 object-contain" />
                <p className="text-xs text-white/70">Agende. Automatize. Cresça.</p>
              </div>
              <DialogHeader className="shrink-0 space-y-1 px-4 pt-3 text-left md:px-6 md:pt-6">
                <DialogTitle className="text-white">Finalize sua assinatura</DialogTitle>
                <DialogDescription className="text-white/60">
                  Preencha os dados de pagamento abaixo. Após confirmar, você acessa o painel.
                </DialogDescription>
              </DialogHeader>
              <div
                data-testid="checkout-embedded-scroll"
                className="checkout-embedded min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-2 pb-2 pt-2 md:px-6"
              >
                {selectedPlanMeta && (
                  <div
                    data-testid="checkout-plan-summary"
                    className="mb-2 flex items-center justify-between gap-2 rounded-xl bg-primary/10 px-3 py-2 ring-1 ring-primary/30"
                  >
                    <span className="rounded-full bg-primary/20 px-2.5 py-0.5 text-xs font-semibold text-white">
                      Plano {selectedPlanMeta.label}
                    </span>
                    <span className="text-sm font-semibold text-white">{selectedPlanMeta.price}</span>
                  </div>
                )}
                <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-primary/20 shadow-lg shadow-primary/10">
                <EmbeddedCheckoutProvider
                  stripe={stripePromise}
                  options={{
                    clientSecret,
                  }}
                >
                  <EmbeddedCheckout />
                </EmbeddedCheckoutProvider>
                </div>
              </div>
              <div className="shrink-0 border-t border-white/10 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                {error && (
                  <div className="mb-2">
                    <p className="text-sm text-destructive">{error}</p>
                    {loginHint}
                  </div>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full border-white/20 bg-transparent text-white hover:bg-white/10 hover:text-white"
                  onClick={handleFallbackRedirect}
                  disabled={loading}
                >
                  Abrir pagamento em nova aba
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
    </TooltipProvider>
  );
}

/** Checkout aberto de dentro do painel: só a escolha de plano, com o plano em uso marcado. */
export function AccountCheckoutModal({ open, onOpenChange, initialPlan = "pro" }: Omit<Props, "account">) {
  const { profile } = useAuth();
  const { data: shop, isFetching } = useQuery({
    queryKey: ["barbershop"],
    queryFn: () => barbershopsApi.get(),
    enabled: open,
  });
  const fromProfile = profile?.barbershops?.find((b) => b.id === profile.barbershop_id)?.name ?? "";
  const account: CheckoutAccount = {
    email: profile?.email ?? "",
    phone: shop?.phone ?? "",
    barbershopName: shop?.name?.trim() || fromProfile,
    currentPlan: profile?.billing_plan ?? "essential",
    loading: open && isFetching && !shop,
  };

  return (
    <CheckoutModal
      open={open}
      onOpenChange={onOpenChange}
      initialPlan={initialPlan}
      account={account}
    />
  );
}

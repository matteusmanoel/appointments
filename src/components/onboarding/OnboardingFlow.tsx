import { useCallback, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { BrainCircuit, CheckCircle2, ListChecks, Plus, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { barbershopsApi, barbersApi, servicesApi, type BusinessHours } from "@/lib/api";
import { hasPro } from "@/lib/plan";
import { formatPhoneAsTyped, formatPhoneDisplay } from "@/lib/input-masks";
import { confirmHours } from "@/lib/business-hours-setup";
import { SERVICE_TEMPLATES, templatesMissing } from "@/lib/service-templates";
import {
  dismissOnboarding,
  markOnboardingDone,
  normalizeBrazilWhatsApp,
  onboardingSteps,
  type OnboardingStepId,
} from "@/lib/onboarding-flow";
import { toastError } from "@/lib/toast-helpers";
import { TypeformShell } from "./TypeformShell";
import { WhatsAppPairingStep } from "./WhatsAppPairingStep";
import { AiSetupChat } from "./AiSetupChat";
import { LoadingIntro } from "@/components/LoadingIntro";

/** Rota da tela de Inteligência (ver App.tsx). */
export const INTELIGENCIA_ROUTE = "/app/inteligencia";

type Props = { onFinish: () => void };

const DAYS = [
  { key: "monday", label: "Seg" },
  { key: "tuesday", label: "Ter" },
  { key: "wednesday", label: "Qua" },
  { key: "thursday", label: "Qui" },
  { key: "friday", label: "Sex" },
  { key: "saturday", label: "Sáb" },
  { key: "sunday", label: "Dom" },
] as const;
type DayKey = (typeof DAYS)[number]["key"];

const TITLES: Record<OnboardingStepId, string> = {
  whatsapp: "Qual o WhatsApp da barbearia?",
  barbers: "Quem atende na barbearia?",
  services: "Quais serviços você oferece?",
  hours: "Quando você abre?",
  connect: "Conecte o WhatsApp",
};

type ManualRow = { name: string; price: string; duration: string };
const emptyRow = (): ManualRow => ({ name: "", price: "", duration: "30" });

export function OnboardingFlow({ onFinish }: Props) {
  const { profile } = useAuth();
  const qc = useQueryClient();
  const pro = hasPro(profile);
  const steps = useMemo(() => onboardingSteps({ pro }), [pro]);
  const barbershopId = profile?.barbershop_id;

  const navigate = useNavigate();
  const [phase, setPhase] = useState<"intro" | "steps" | "ai" | "celebrate" | "success">("intro");
  const [index, setIndex] = useState(0);
  const step = steps[Math.min(index, steps.length - 1)];

  const shopQ = useQuery({ queryKey: ["barbershop"], queryFn: () => barbershopsApi.get() });
  const barbersQ = useQuery({ queryKey: ["barbers"], queryFn: () => barbersApi.list() });
  const servicesQ = useQuery({ queryKey: ["services"], queryFn: () => servicesApi.list() });
  const existingBarbers = barbersQ.data ?? [];
  const existingServices = servicesQ.data ?? [];

  // whatsapp
  const [phone, setPhone] = useState("");
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  useEffect(() => {
    if (!phoneTouched && shopQ.data?.phone) setPhone(formatPhoneDisplay(shopQ.data.phone));
  }, [shopQ.data?.phone, phoneTouched]);

  // barbers
  const [barberInput, setBarberInput] = useState("");
  const [newBarbers, setNewBarbers] = useState<string[]>([]);

  // services
  const [svcMode, setSvcMode] = useState<"none" | "template" | "manual">("none");
  const [rows, setRows] = useState<ManualRow[]>([emptyRow()]);

  // hours
  const [days, setDays] = useState<DayKey[]>(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]);
  const [openAt, setOpenAt] = useState("09:00");
  const [closeAt, setCloseAt] = useState("19:00");
  const [hoursLoaded, setHoursLoaded] = useState(false);
  useEffect(() => {
    const bh = shopQ.data?.business_hours;
    if (hoursLoaded || !bh) return;
    const open = DAYS.filter((d) => bh[d.key]);
    if (open.length) {
      setDays(open.map((d) => d.key));
      const first = bh[open[0].key];
      if (first) {
        setOpenAt(first.start.slice(0, 5));
        setCloseAt(first.end.slice(0, 5));
      }
    }
    setHoursLoaded(true);
  }, [shopQ.data?.business_hours, hoursLoaded]);

  // connect
  const [pairConnected, setPairConnected] = useState(false);
  const onPairState = useCallback((s: { connected: boolean }) => setPairConnected(s.connected), []);
  // Conectou: replay do vídeo de abertura e, em seguida, a tela de sucesso.
  const onPairConnected = useCallback(() => {
    setPairConnected(true);
    markOnboardingDone(barbershopId);
    setPhase("celebrate");
  }, [barbershopId]);

  const finish = useCallback(() => {
    markOnboardingDone(barbershopId);
    void qc.invalidateQueries({ queryKey: ["barbershop"] });
    void qc.invalidateQueries({ queryKey: ["barbers"] });
    void qc.invalidateQueries({ queryKey: ["services"] });
    onFinish();
  }, [barbershopId, qc, onFinish]);

  /** Sai sem concluir: não reabre sozinho; o checklist do Dashboard segue pendente para retomar. */
  const postpone = useCallback(() => {
    dismissOnboarding(barbershopId);
    void qc.invalidateQueries({ queryKey: ["barbershop"] });
    void qc.invalidateQueries({ queryKey: ["barbers"] });
    void qc.invalidateQueries({ queryKey: ["services"] });
    onFinish();
  }, [barbershopId, qc, onFinish]);

  const goNext = useCallback(() => {
    if (index + 1 >= steps.length) finish();
    else setIndex(index + 1);
  }, [index, steps.length, finish]);

  const goToConnectStepOrFinish = useCallback(() => {
    void qc.invalidateQueries({ queryKey: ["barbershop"] });
    void qc.invalidateQueries({ queryKey: ["barbers"] });
    void qc.invalidateQueries({ queryKey: ["services"] });
    const connectIdx = steps.indexOf("connect");
    if (connectIdx >= 0) {
      setIndex(connectIdx);
      setPhase("steps");
    } else {
      finish();
    }
  }, [qc, steps, finish]);

  const addBarber = () => {
    const name = barberInput.trim();
    if (!name) return;
    setNewBarbers((l) => [...l, name]);
    setBarberInput("");
  };

  const save = useMutation({
    mutationFn: async (): Promise<boolean> => {
      switch (step) {
        case "whatsapp": {
          const n = normalizeBrazilWhatsApp(phone);
          if (!n) {
            setPhoneError("Número inválido. Use DDD + número.");
            return false;
          }
          setPhoneError(null);
          await barbershopsApi.patch({ phone: n });
          return true;
        }
        case "barbers": {
          const pending = barberInput.trim() ? [...newBarbers, barberInput.trim()] : newBarbers;
          if (existingBarbers.length + pending.length < 1) return false;
          for (const name of pending) await barbersApi.create({ name });
          setNewBarbers([]);
          setBarberInput("");
          await qc.invalidateQueries({ queryKey: ["barbers"] });
          return true;
        }
        case "services": {
          if (svcMode === "template") {
            const missing = templatesMissing(existingServices.map((s) => s.name));
            for (const t of missing) {
              await servicesApi.create({
                name: t.name,
                category: t.category,
                duration_minutes: t.duration_minutes,
                price: t.price,
              });
            }
          } else if (svcMode === "manual") {
            const valid = rows
              .map((r) => ({
                name: r.name.trim(),
                price: Number(r.price.replace(",", ".")),
                duration: Number(r.duration),
              }))
              .filter((r) => r.name && Number.isFinite(r.price) && r.price >= 0 && r.duration > 0);
            if (valid.length === 0 && existingServices.length === 0) return false;
            for (const r of valid) {
              await servicesApi.create({ name: r.name, price: r.price, duration_minutes: r.duration });
            }
          } else if (existingServices.length === 0) {
            return false;
          }
          await qc.invalidateQueries({ queryKey: ["services"] });
          return true;
        }
        case "hours": {
          if (days.length === 0 || !openAt || !closeAt || openAt >= closeAt) return false;
          const current = shopQ.data?.business_hours ?? {};
          const bh: BusinessHours = {};
          for (const d of DAYS) {
            const prev = current[d.key];
            bh[d.key] = days.includes(d.key)
              ? { ...(prev ?? {}), start: openAt, end: closeAt }
              : null;
          }
          await barbershopsApi.patch({ business_hours: bh });
          confirmHours(barbershopId);
          await qc.invalidateQueries({ queryKey: ["barbershop"] });
          return true;
        }
        default:
          return true;
      }
    },
    onSuccess: (ok) => {
      if (ok) goNext();
    },
    onError: (e) => toastError(e instanceof Error ? e.message : "Não foi possível salvar."),
  });

  if (phase === "celebrate") {
    return (
      <div className="h-[100dvh] w-full bg-[#070709]">
        <LoadingIntro open onDone={() => setPhase("success")} />
      </div>
    );
  }

  if (phase === "success") {
    return (
      <TypeformShell
        progress={1}
        stepKey="success"
        title="WhatsApp conectado!"
        hint="Sua assistente já pode atender os clientes da barbearia pelo WhatsApp."
        primaryLabel="Ir para Inteligência"
        onPrimary={() => {
          finish();
          navigate(INTELIGENCIA_ROUTE);
        }}
      >
        <div
          role="status"
          data-testid="whatsapp-connected-success"
          className="flex flex-col items-center gap-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-5 py-8 text-center"
        >
          <span className="flex h-20 w-20 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 ring-8 ring-emerald-500/10 animate-in zoom-in-50 duration-500 motion-reduce:animate-none dark:text-emerald-400">
            <CheckCircle2 className="h-11 w-11" aria-hidden />
          </span>
          <div className="space-y-1">
            <p className="text-lg font-semibold">Tudo pronto</p>
            <p className="text-sm text-muted-foreground">
              Acompanhe conversas, próximos atendimentos e lembretes em tempo real na tela de Inteligência.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-background/80 px-3 py-1 text-xs font-medium text-muted-foreground">
            <BrainCircuit className="h-3.5 w-3.5 text-primary" aria-hidden />
            Inteligência ativa
          </span>
        </div>
      </TypeformShell>
    );
  }

  if (phase === "ai") {
    return (
      <AiSetupChat
        onDone={goToConnectStepOrFinish}
        onClose={() => setPhase(index === 0 && step === steps[0] ? "intro" : "steps")}
      />
    );
  }

  if (phase === "intro") {
    return (
      <TypeformShell
        progress={0}
        stepKey="intro"
        title="Vamos deixar sua barbearia pronta"
        hint="Leva poucos minutos."
        primaryLabel=""
        onPrimary={() => {}}
        hideFooter
      >
        <div className="flex flex-col gap-3">
          <button
            type="button"
            onClick={() => setPhase("steps")}
            className="flex min-h-16 items-center gap-3 rounded-xl border border-primary bg-primary/10 p-4 text-left transition-colors hover:bg-primary/15"
          >
            <ListChecks className="h-6 w-6 text-primary" />
            <span className="font-medium">Configurar passo a passo</span>
          </button>
          <button
            type="button"
            onClick={() => setPhase("ai")}
            className="flex min-h-16 items-center gap-3 rounded-xl border border-border bg-card p-4 text-left transition-colors hover:border-primary/60"
          >
            <Sparkles className="h-6 w-6 text-primary" />
            <span className="font-medium">Falar com uma IA</span>
          </button>
          <button
            type="button"
            onClick={postpone}
            className="min-h-10 text-sm text-muted-foreground underline underline-offset-2"
          >
            Agora não
          </button>
        </div>
      </TypeformShell>
    );
  }

  const isLast = index + 1 >= steps.length;
  const back = () => (index === 0 ? setPhase("intro") : setIndex(index - 1));

  let body: JSX.Element;
  let disabled = false;
  let hint: string | undefined;

  if (step === "whatsapp") {
    disabled = !normalizeBrazilWhatsApp(phone);
    hint = "Obrigatório: é por ele que a assistente atende seus clientes. Informe DDD + número.";
    body = (
      <div className="space-y-2">
        <Input
          aria-label="WhatsApp da barbearia"
          inputMode="tel"
          autoComplete="tel"
          autoFocus
          value={phone}
          onChange={(e) => {
            setPhoneTouched(true);
            setPhone(formatPhoneAsTyped(e.target.value));
          }}
          onKeyDown={(e) => e.key === "Enter" && !disabled && save.mutate()}
          placeholder="(45) 99999-9999"
          required
          aria-required="true"
          aria-invalid={phoneTouched && disabled ? true : undefined}
          className="h-14 text-lg"
        />
        {phoneError ? (
          <p role="alert" className="text-sm text-destructive">{phoneError}</p>
        ) : (
          phoneTouched &&
          disabled &&
          phone.replace(/\D/g, "").length >= 10 && (
            <p className="text-sm text-destructive">Número inválido. Use DDD + número.</p>
          )
        )}
      </div>
    );
  } else if (step === "barbers") {
    const total = existingBarbers.length + newBarbers.length + (barberInput.trim() ? 1 : 0);
    disabled = total < 1;
    hint = "Adicione pelo menos um.";
    body = (
      <div className="space-y-3">
        <div className="flex gap-2">
          <Input
            aria-label="Nome do barbeiro"
            autoFocus
            value={barberInput}
            onChange={(e) => setBarberInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addBarber();
              }
            }}
            placeholder="Nome do barbeiro"
            className="h-12 text-base"
          />
          <Button type="button" variant="secondary" onClick={addBarber} className="min-h-12 gap-1">
            <Plus className="h-4 w-4" />
            Adicionar
          </Button>
        </div>
        <ul className="flex flex-wrap gap-2">
          {existingBarbers.map((b) => (
            <li key={b.id} className="rounded-full border border-border bg-card px-3 py-1.5 text-sm">
              {b.name}
            </li>
          ))}
          {newBarbers.map((n, i) => (
            <li
              key={`${n}-${i}`}
              className="flex items-center gap-1 rounded-full border border-primary/50 bg-primary/10 py-1.5 pl-3 pr-1.5 text-sm"
            >
              {n}
              <button
                type="button"
                aria-label={`Remover ${n}`}
                onClick={() => setNewBarbers((l) => l.filter((_, j) => j !== i))}
                className="rounded-full p-1 hover:bg-primary/20"
              >
                <X className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  } else if (step === "services") {
    const validManual = rows.some((r) => r.name.trim() && Number(r.price.replace(",", ".")) >= 0 && r.price !== "");
    disabled =
      svcMode === "manual"
        ? !validManual && existingServices.length === 0
        : svcMode === "none"
          ? existingServices.length === 0
          : false;
    hint = existingServices.length ? `${existingServices.length} já cadastrado(s).` : "Preços ajustáveis depois.";
    body = (
      <div className="space-y-3">
        <div className="grid gap-3">
          <button
            type="button"
            aria-pressed={svcMode === "template"}
            onClick={() => setSvcMode("template")}
            className={cn(
              "min-h-14 rounded-xl border p-4 text-left font-medium transition-colors",
              svcMode === "template" ? "border-primary bg-primary/10" : "border-border bg-card",
            )}
          >
            Usar template rápido
            <span className="mt-1 block text-xs font-normal text-muted-foreground">
              {SERVICE_TEMPLATES.map((t) => t.name).join(", ")}
            </span>
          </button>
          <button
            type="button"
            aria-pressed={svcMode === "manual"}
            onClick={() => setSvcMode("manual")}
            className={cn(
              "min-h-14 rounded-xl border p-4 text-left font-medium transition-colors",
              svcMode === "manual" ? "border-primary bg-primary/10" : "border-border bg-card",
            )}
          >
            Criar manualmente
          </button>
        </div>
        {svcMode === "manual" && (
          <div className="space-y-2">
            {rows.map((r, i) => (
              <div key={i} className="grid grid-cols-[1fr_5rem_4.5rem] gap-2">
                <Input
                  aria-label="Nome do serviço"
                  placeholder="Serviço"
                  value={r.name}
                  onChange={(e) => setRows((l) => l.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
                  className="h-12"
                />
                <Input
                  aria-label="Preço"
                  inputMode="decimal"
                  placeholder="R$"
                  value={r.price}
                  onChange={(e) => setRows((l) => l.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))}
                  className="h-12"
                />
                <Input
                  aria-label="Duração em minutos"
                  inputMode="numeric"
                  placeholder="min"
                  value={r.duration}
                  onChange={(e) => setRows((l) => l.map((x, j) => (j === i ? { ...x, duration: e.target.value.replace(/\D/g, "") } : x)))}
                  className="h-12"
                />
              </div>
            ))}
            <Button type="button" variant="ghost" size="sm" onClick={() => setRows((l) => [...l, emptyRow()])} className="gap-1">
              <Plus className="h-4 w-4" />
              Outro serviço
            </Button>
          </div>
        )}
      </div>
    );
  } else if (step === "hours") {
    disabled = days.length === 0 || !openAt || !closeAt || openAt >= closeAt;
    body = (
      <div className="space-y-5">
        <div className="grid w-full grid-cols-7 gap-1.5" role="group" aria-label="Dias de funcionamento">
          {DAYS.map((d) => {
            const on = days.includes(d.key);
            return (
              <button
                key={d.key}
                type="button"
                aria-pressed={on}
                onClick={() => setDays((l) => (on ? l.filter((k) => k !== d.key) : [...l, d.key]))}
                className={cn(
                  "flex h-12 min-w-0 items-center justify-center rounded-xl border px-0 text-xs font-semibold transition-colors touch-manipulation sm:text-sm",
                  on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground",
                )}
              >
                {d.label}
              </button>
            );
          })}
        </div>
        <div className="grid w-full grid-cols-2 gap-3">
          {(
            [
              { label: "Abre", value: openAt, set: setOpenAt },
              { label: "Fecha", value: closeAt, set: setCloseAt },
            ] as const
          ).map((f) => (
            <label key={f.label} className="flex min-w-0 flex-col gap-1.5 text-sm text-muted-foreground">
              {f.label}
              <Input
                type="time"
                value={f.value}
                onChange={(e) => f.set(e.target.value)}
                // iOS Safari impõe largura mínima ao input time: appearance-none + min-w-0 evitam vazar.
                className="h-12 w-full min-w-0 max-w-full appearance-none px-3 text-center text-base tabular-nums text-foreground [&::-webkit-date-and-time-value]:text-center"
              />
            </label>
          ))}
        </div>
        {openAt && closeAt && openAt >= closeAt && (
          <p role="alert" className="text-sm text-destructive">O horário de fechamento precisa ser depois da abertura.</p>
        )}
      </div>
    );
  } else {
    hint = "Último passo: conecte o WhatsApp para a assistente começar a atender.";
    body = (
      <WhatsAppPairingStep
        initialPhone={normalizeBrazilWhatsApp(phone) ?? phone}
        onConnected={onPairConnected}
        onStateChange={onPairState}
      />
    );
  }

  const isConnect = step === "connect";
  return (
    <TypeformShell
      progress={(index + 1) / steps.length}
      stepKey={step}
      title={TITLES[step]}
      hint={hint}
      onBack={back}
      onAi={() => setPhase("ai")}
      primaryLabel={isLast ? "Concluir" : "Continuar"}
      primaryDisabled={isConnect ? !pairConnected : disabled}
      primaryLoading={save.isPending}
      onPrimary={() => (isConnect ? onPairConnected() : save.mutate())}
      secondary={isConnect ? { label: "Conectar depois", onClick: postpone } : undefined}
      onClose={isConnect ? { label: "Fechar e conectar depois", onClick: postpone } : undefined}
    >
      {body}
    </TypeformShell>
  );
}

export default OnboardingFlow;

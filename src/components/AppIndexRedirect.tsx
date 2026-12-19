import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { hasPro } from "@/lib/plan";
import { whatsappApi, type WhatsAppConnection } from "@/lib/api";
import { LoadingState } from "@/components/LoadingState";

const WHATSAPP_QUERY_KEY = ["integrations", "whatsapp"] as const;
const DECISION_TIMEOUT_MS = 2500;

type Landing = "inteligencia" | "dashboard";

const hintKey = (barbershopId: string) => `navalhia_landing_${barbershopId}`;

function readHint(barbershopId: string): Landing | null {
  try {
    const v = localStorage.getItem(hintKey(barbershopId));
    return v === "inteligencia" || v === "dashboard" ? v : null;
  } catch {
    return null;
  }
}

function writeHint(barbershopId: string, v: Landing) {
  try {
    localStorage.setItem(hintKey(barbershopId), v);
  } catch {
    /* storage indisponível */
  }
}

const toPath = (l: Landing) => (l === "inteligencia" ? "/app/inteligencia" : "/app/dashboard");

/**
 * Landing de `/app`: Inteligência quando o WhatsApp está conectado (planos Pro/Premium);
 * caso contrário, Dashboard. Usa cache do React Query ou a última decisão salva para
 * redirecionar na hora; em erro ou demora cai no Dashboard.
 */
export function AppIndexRedirect() {
  const queryClient = useQueryClient();
  const { profile } = useAuth();
  const barbershopId = profile?.barbershop_id ?? null;
  const pro = hasPro(profile);

  const cached = queryClient.getQueryData<WhatsAppConnection>(WHATSAPP_QUERY_KEY);
  const hint = barbershopId ? readHint(barbershopId) : null;

  const [decision, setDecision] = useState<Landing | null>(() => {
    if (!pro) return "dashboard";
    if (cached) return cached.connected ? "inteligencia" : "dashboard";
    return hint;
  });

  useEffect(() => {
    if (!pro) {
      setDecision("dashboard");
      return;
    }
    let cancelled = false;
    const finish = (l: Landing) => {
      if (barbershopId) writeHint(barbershopId, l);
      if (!cancelled) setDecision((prev) => prev ?? l);
    };
    const timer = setTimeout(() => finish("dashboard"), DECISION_TIMEOUT_MS);
    queryClient
      .fetchQuery({ queryKey: WHATSAPP_QUERY_KEY, queryFn: () => whatsappApi.get(), staleTime: 30_000, retry: false })
      .then((c) => {
        clearTimeout(timer);
        finish(c?.connected ? "inteligencia" : "dashboard");
      })
      .catch(() => {
        clearTimeout(timer);
        if (!cancelled) setDecision((prev) => prev ?? "dashboard");
      });
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [pro, barbershopId, queryClient]);

  if (!decision) return <LoadingState fullPage />;
  return <Navigate to={toPath(decision)} replace />;
}

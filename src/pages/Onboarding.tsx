import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CheckCircle2, Mail, Loader2 } from "lucide-react";
import { billingApi, authApi } from "@/lib/api";
import { LoadingState } from "@/components/LoadingState";
import { SupportContactLine } from "@/components/SupportContact";
import { useAuth } from "@/contexts/AuthContext";
import { toastError, toastSuccess } from "@/lib/toast-helpers";
import { ONBOARDING_SESSION_KEY, canTrack, trackPurchase } from "@/lib/tracking";

type SessionState = "loading" | "pending" | "ready" | "consumed" | "error";

function readStashedSessionId(): string | null {
  try {
    return sessionStorage.getItem(ONBOARDING_SESSION_KEY);
  } catch {
    return null;
  }
}

function fetchSession(sessionId: string) {
  return billingApi.getSession(sessionId);
}

export default function Onboarding() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { loginWithToken } = useAuth();
  // O session_id pode ter sido tirado da barra de endereço antes do Purchase (pixels leem a URL): guardado na aba.
  const sessionId = searchParams.get("session_id") ?? readStashedSessionId();
  const [state, setState] = useState<SessionState>("loading");
  const [entering, setEntering] = useState(false);
  const [data, setData] = useState<{
    email: string;
    barbershop_name?: string;
    token?: string;
    message?: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recoveryEmail, setRecoveryEmail] = useState("");
  const [recoverySending, setRecoverySending] = useState(false);

  const loadSession = useCallback(() => {
    if (!sessionId) {
      setError("Link inválido. Use o link enviado após o pagamento.");
      setState("error");
      return;
    }
    setState("loading");
    setError(null);
    fetchSession(sessionId)
      .then((res) => {
        setData(res);
        setState(res.token ? "ready" : "pending");
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Erro ao carregar dados");
        setState("error");
      });
  }, [sessionId]);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  // Retorno de sucesso do Stripe: Purchase uma vez por session_id (guarda no localStorage).
  useEffect(() => {
    if (!sessionId) return;
    if (canTrack()) {
      // trackPurchase limpa a query (session_id) da URL antes do evento; o id fica só nesta aba para recarregar a página.
      try {
        sessionStorage.setItem(ONBOARDING_SESSION_KEY, sessionId);
      } catch {
        /* ignore */
      }
    }
    trackPurchase({ sessionId });
  }, [sessionId]);

  // If provisioning is still happening, poll for a short period.
  useEffect(() => {
    if (state !== "pending" || !sessionId) return;
    let cancelled = false;
    const startedAt = Date.now();
    const tick = async () => {
      if (cancelled) return;
      // Stop after ~45s and show fallback actions.
      if (Date.now() - startedAt > 45_000) {
        setState("consumed");
        setData((d) => d ?? { email: "", message: "Seu acesso está sendo criado. Se não entrar automaticamente, clique em Ir para o painel e use 'Esqueci minha senha'." });
        return;
      }
      try {
        const res = await fetchSession(sessionId);
        if (cancelled) return;
        setData(res);
        if (res.token) setState("ready");
      } catch {
        // Ignore transient errors during provisioning; keep polling
      }
      if (!cancelled) setTimeout(tick, 1500);
    };
    const t = setTimeout(tick, 1500);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [state, sessionId]);

  // Must run unconditionally (Rules of Hooks) — used in "consumed" and "ready" UI below.
  const emailForRecovery = useMemo(() => (data?.email || recoveryEmail).trim(), [data?.email, recoveryEmail]);

  const enterPanel = async () => {
    if (!data?.token || entering) return;
    setEntering(true);
    try {
      await loginWithToken(data.token, { skipRefetch: true });
      navigate("/app", { replace: true });
    } catch {
      toastError("Não foi possível entrar. Tente de novo.");
      setEntering(false);
    }
  };

  if (state === "loading") {
    return <LoadingState fullPage className="bg-muted" />;
  }

  const handleRecoveryPassword = async (email: string) => {
    const trimmed = email.trim();
    if (!trimmed) return;
    setRecoverySending(true);
    try {
      await authApi.forgotPassword(trimmed);
      toastSuccess("Enviamos uma senha temporária. Confira a caixa de entrada e o spam.");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.includes("Nenhuma conta encontrada")) {
        toastError("E-mail não cadastrado", undefined, msg || "Não há conta cadastrada com este e-mail.");
        return;
      }
      toastError("Não foi possível enviar. Tente novamente em alguns minutos.", err);
    } finally {
      setRecoverySending(false);
    }
  };

  if (state === "error") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-muted p-4">
        <div className="bg-background rounded-lg shadow-lg p-6 max-w-md w-full text-center">
          <p className="text-destructive font-medium mb-2">{error}</p>
          <p className="text-sm text-muted-foreground mb-2">
            Suas credenciais de acesso podem ter sido enviadas para o <strong>e-mail que você usou no pagamento</strong>. Confira a caixa de entrada e a pasta de spam.
          </p>
          <p className="text-sm text-muted-foreground mb-4">
            Não recebeu o e-mail? Informe o e-mail do pagamento abaixo e clique em <strong>Gerar nova senha</strong>. Você receberá uma senha temporária por e-mail (se o envio estiver disponível). Depois use-a na tela de login.
          </p>
          <div className="flex flex-col gap-3 mb-4 text-left">
            <Input
              type="email"
              placeholder="E-mail usado no pagamento"
              value={recoveryEmail}
              onChange={(e) => setRecoveryEmail(e.target.value)}
            />
            <Button
              variant="secondary"
              onClick={() => handleRecoveryPassword(recoveryEmail)}
              disabled={recoverySending || !recoveryEmail.trim()}
            >
              {recoverySending ? "Enviando..." : "Gerar nova senha"}
            </Button>
          </div>
          <div className="flex flex-col sm:flex-row gap-2 justify-center">
            <Button onClick={loadSession} variant="outline">
              Tentar novamente
            </Button>
            <Link to="/login?first_access=1">
              <Button>Ir para o painel</Button>
            </Link>
            <Link to="/">
              <Button variant="outline">Voltar ao início</Button>
            </Link>
          </div>
          <SupportContactLine className="mt-4 text-center text-sm text-muted-foreground" />
        </div>
      </div>
    );
  }

  if (state === "pending") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-muted p-4">
        <div className="bg-background rounded-lg shadow-lg p-6 max-w-md w-full text-center space-y-4">
          <div className="flex items-center justify-center gap-2">
            <Loader2 className="w-5 h-5 animate-spin" />
            <p className="font-medium">Pagamento confirmado</p>
          </div>
          <p className="text-sm text-muted-foreground">
            Aguarde enquanto estamos criando seu usuário e preparando o primeiro acesso.
          </p>
          {data?.message && (
            <p className="text-xs text-muted-foreground">{data.message}</p>
          )}
          <div className="flex flex-col sm:flex-row gap-2 justify-center pt-2">
            <Button onClick={loadSession} variant="outline">
              Atualizar
            </Button>
            <Link to="/login?first_access=1">
              <Button>Ir para o painel</Button>
            </Link>
          </div>
          <SupportContactLine className="text-center text-sm text-muted-foreground" />
        </div>
      </div>
    );
  }

  if (state === "consumed") {
    return (
      <div className="min-h-screen bg-gradient-to-b from-background to-muted/30 flex flex-col items-center justify-center p-4">
        <div className="bg-background rounded-xl shadow-lg border max-w-lg w-full p-6 md:p-8 space-y-4">
          <h1 className="text-xl font-semibold">Pagamento confirmado</h1>
          <p className="text-sm text-muted-foreground">
            {data?.message || "Seu acesso está sendo criado. Se não entrar, gere uma nova senha."}
          </p>
          {emailForRecovery && (
            <Button
              variant="secondary"
              onClick={() => handleRecoveryPassword(emailForRecovery)}
              disabled={recoverySending}
            >
              {recoverySending ? "Enviando..." : "Gerar nova senha"}
            </Button>
          )}
          <Link to="/login?first_access=1">
            <Button className="w-full">Ir para o painel</Button>
          </Link>
          <SupportContactLine className="text-center text-sm text-muted-foreground" />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-background to-muted/30 flex flex-col items-center justify-center p-4">
      <div className="bg-background rounded-xl border shadow-lg max-w-md w-full p-6 md:p-8">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
            <CheckCircle2 className="w-5 h-5 text-primary" />
          </div>
          <h1 className="text-xl font-semibold">Pagamento confirmado</h1>
        </div>
        <p className="text-sm text-muted-foreground mb-4">
          Na próxima tela você define sua senha.
        </p>
        {data?.email && (
          <div className="rounded-lg bg-muted px-4 py-3 mb-6 flex items-center justify-center gap-2">
            <Mail className="w-4 h-4 text-muted-foreground shrink-0" />
            <span className="text-sm font-mono break-all">{data.email}</span>
          </div>
        )}
        <Button className="w-full" disabled={entering || !data?.token} onClick={() => void enterPanel()}>
          {entering ? "Entrando..." : "Entrar no painel"}
        </Button>
        <SupportContactLine className="mt-4 text-center text-sm text-muted-foreground" />
      </div>
    </div>
  );
}

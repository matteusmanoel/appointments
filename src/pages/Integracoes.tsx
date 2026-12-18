import { useState, useEffect } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { integrationsApi, billingApi, whatsappApi, type ApiKeyItem } from "@/lib/api";
import { formatPhoneBR, parsePhoneBR } from "@/lib/input-masks";
import { hasPro } from "@/lib/plan";
import { useAuth } from "@/contexts/AuthContext";
import { Key, Plus, Trash2, Copy, Check, Loader2, AlertCircle } from "lucide-react";
import { InfoHint } from "@/components/InfoHint";
import { EmptyState } from "@/components/EmptyState";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { ConfirmDialog } from "@/components/shared";
import { toastError, toastSuccess } from "@/lib/toast-helpers";
import { UpgradeGate } from "@/components/UpgradeGate";
import { useMobilePageTitle } from "@/components/layout/mobile-page-title";
import { WhatsAppSetupStepper, TAB_CONFIG } from "@/components/whatsapp/WhatsAppSetupStepper";
import { ConnectTab } from "@/components/whatsapp/ConnectTab";
import { nativeAiUiEnabled, NATIVE_AI_ONLY_STEPS } from "@/lib/native-ai-ui";
import { isIntegrationTabHidden, DEV_HIDDEN_INTEGRATION_TABS, showInDevelopmentFeatures } from "@/lib/feature-flags";

function ApiKeysTab() {
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [newKeyName, setNewKeyName] = useState("");
  const [createdKey, setCreatedKey] = useState<{
    api_key: string;
    name: string;
  } | null>(null);
  const [revokeId, setRevokeId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [n8nUrlDraft, setN8nUrlDraft] = useState("");

  const { data: keys, isLoading } = useQuery({
    queryKey: ["integrations", "api-keys"],
    queryFn: () => integrationsApi.listApiKeys(),
  });

  const {
    data: n8nWebhook,
    isFetching: n8nWebhookFetching,
    isPlaceholderData: n8nWebhookPlaceholder,
    isError: n8nWebhookError,
    error: n8nWebhookErrorDetail,
    refetch: refetchN8nWebhook,
  } = useQuery({
    queryKey: ["integrations", "n8n-webhook"],
    queryFn: () => integrationsApi.getN8nWebhook(),
    /** Evita `isPending` longo / skeleton infinito quando a rede ou o proxy demoram. */
    placeholderData: { n8n_chat_webhook_url: null },
    retry: 1,
  });

  useEffect(() => {
    if (n8nWebhookFetching && n8nWebhookPlaceholder) return;
    setN8nUrlDraft(n8nWebhook?.n8n_chat_webhook_url ?? "");
  }, [n8nWebhook?.n8n_chat_webhook_url, n8nWebhookFetching, n8nWebhookPlaceholder]);

  const saveN8nMutation = useMutation({
    mutationFn: (url: string | null) => integrationsApi.updateN8nWebhook(url),
    onSuccess: (data) => {
      queryClient.setQueryData(["integrations", "n8n-webhook"], data);
      setN8nUrlDraft(data.n8n_chat_webhook_url ?? "");
      toastSuccess("URL do webhook salva");
    },
    onError: (e) =>
      toastError(e instanceof Error ? e.message : "Erro ao salvar URL do n8n"),
  });

  const createMutation = useMutation({
    mutationFn: (name: string) => integrationsApi.createApiKey(name),
    onSuccess: (data) => {
      setCreatedKey({ api_key: data.api_key, name: data.name });
      setNewKeyName("");
      queryClient.invalidateQueries({ queryKey: ["integrations", "api-keys"] });
    },
    onError: (e) =>
      toastError(e instanceof Error ? e.message : "Erro ao criar chave"),
  });

  const revokeMutation = useMutation({
    mutationFn: (id: string) => integrationsApi.revokeApiKey(id),
    onSuccess: () => {
      setRevokeId(null);
      queryClient.invalidateQueries({ queryKey: ["integrations", "api-keys"] });
      toastSuccess("Chave revogada");
    },
    onError: (e) =>
      toastError(e instanceof Error ? e.message : "Erro ao revogar"),
  });

  const handleCreate = () => {
    const name = newKeyName.trim() || "n8n";
    createMutation.mutate(name);
    setCreateOpen(false);
  };

  const copyKey = (key: string) => {
    navigator.clipboard.writeText(key);
    setCopied(true);
    toastSuccess("Chave copiada");
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <>
      <div className="flex flex-col gap-6 w-full min-h-0">
        <div className="flex items-center gap-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10">
            <Key className="h-5 w-5 text-primary" aria-hidden />
          </div>
          <div>
            <h3 className="flex items-center gap-1 font-semibold text-foreground">
              Chaves de API
              <InfoHint text="Envie no header X-API-Key nas requisições do n8n e de outras integrações." />
            </h3>
            <p className="text-sm text-muted-foreground">Uma chave por integração.</p>
          </div>
        </div>

        <div className="rounded-xl border border-border/60 bg-card/50 p-4 space-y-3">
          <div>
            <h4 className="flex items-center gap-1 text-sm font-medium text-foreground">
              Webhook n8n
              <InfoHint text="Com a IA nativa desligada, a API chama esta Production URL do n8n. Cole o https completo. Vazio usa a variável global do servidor." />
            </h4>
            <p className="mt-1 text-sm text-muted-foreground">URL de produção do fluxo.</p>
          </div>
          {n8nWebhookError && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" aria-hidden />
              <AlertTitle>Não foi possível carregar a URL</AlertTitle>
              <AlertDescription className="flex flex-col sm:flex-row sm:items-center gap-2">
                <span className="break-words">
                  {n8nWebhookErrorDetail instanceof Error
                    ? n8nWebhookErrorDetail.message
                    : "Erro desconhecido"}
                </span>
                <Button type="button" variant="outline" size="sm" className="shrink-0 w-fit" onClick={() => refetchN8nWebhook()}>
                  Tentar de novo
                </Button>
              </AlertDescription>
            </Alert>
          )}
          <div className="flex flex-col sm:flex-row gap-2 sm:items-end">
            <div className="flex-1 grid gap-2">
              <Label htmlFor="n8n-webhook-url" className="flex items-center gap-2">
                Production URL do webhook
                {n8nWebhookFetching && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" aria-hidden />
                )}
              </Label>
              <Input
                id="n8n-webhook-url"
                type="url"
                name="n8n_webhook_url"
                autoComplete="off"
                placeholder="https://seu-n8n.com/webhook/..."
                value={n8nUrlDraft}
                onChange={(e) => setN8nUrlDraft(e.target.value)}
                disabled={saveN8nMutation.isPending}
              />
            </div>
            <div className="flex gap-2 shrink-0">
              <Button
                type="button"
                variant="secondary"
                disabled={saveN8nMutation.isPending}
                onClick={() => {
                  setN8nUrlDraft("");
                  saveN8nMutation.mutate(null);
                }}
              >
                Limpar
              </Button>
              <Button
                type="button"
                disabled={saveN8nMutation.isPending}
                onClick={() => {
                  const t = n8nUrlDraft.trim();
                  saveN8nMutation.mutate(t === "" ? null : t);
                }}
              >
                Salvar
              </Button>
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <h4 className="text-sm font-medium text-muted-foreground flex items-center gap-2">
            <Key className="h-4 w-4" />
            Suas chaves
          </h4>
          {isLoading ? (
            <Skeleton className="h-24 w-full rounded-xl shrink-0" />
          ) : (
            <div className="rounded-xl border border-border/60 bg-card/50 overflow-hidden">
              {keys?.length === 0 ? (
                <div className="flex-1 flex items-center justify-center min-h-[200px] p-6">
                  <EmptyState
                    icon={<Key className="h-12 w-12" strokeWidth={1.5} />}
                    title="Nenhuma chave de API"
                    description="Crie uma chave para usar no n8n ou outras integrações."
                    action={
                      <Button onClick={() => setCreateOpen(true)} size="sm">
                        <Plus className="h-4 w-4 mr-2" />
                        Nova chave
                      </Button>
                    }
                  />
                </div>
              ) : (
                <ul className="divide-y divide-border/60">
                  {(keys ?? []).map((k: ApiKeyItem) => (
                    <li
                      key={k.id}
                      className="flex items-center justify-between p-4 bg-card text-card-foreground"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Key className="h-5 w-5 text-muted-foreground shrink-0" />
                        <div className="min-w-0">
                          <p className="font-medium">{k.name}</p>
                          <p className="text-xs text-muted-foreground">
                            Criada em{" "}
                            {new Date(k.created_at).toLocaleDateString("pt-BR")}
                            {k.last_used_at &&
                              ` · Último uso: ${new Date(k.last_used_at).toLocaleString("pt-BR")}`}
                          </p>
                        </div>
                      </div>
                      {k.revoked ? (
                        <span className="text-sm text-muted-foreground shrink-0">
                          Revogada
                        </span>
                      ) : (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-destructive hover:text-destructive shrink-0"
                          onClick={() => setRevokeId(k.id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {keys && keys.length > 0 && (
                <div className="p-4 border-t border-border/60">
                  <Button onClick={() => setCreateOpen(true)} size="sm">
                    <Plus className="h-4 w-4 mr-2" />
                    Nova chave
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nova chave de API</DialogTitle>
            <DialogDescription>
              Dê um nome para identificar esta chave (ex.: n8n-prod).
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="key-name">Nome</Label>
              <Input
                id="key-name"
                placeholder="n8n"
                value={newKeyName}
                onChange={(e) => setNewKeyName(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={handleCreate} disabled={createMutation.isPending}>
              Criar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!createdKey}
        onOpenChange={(open) => !open && setCreatedKey(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Chave criada</DialogTitle>
            <DialogDescription>
              Copie e guarde esta chave. Ela não será exibida novamente.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-2 rounded-lg bg-muted p-3 font-mono text-sm break-all">
            <span className="flex-1 select-all">{createdKey?.api_key}</span>
            <Button
              size="icon"
              variant="ghost"
              onClick={() => createdKey && copyKey(createdKey.api_key)}
            >
              {copied ? (
                <Check className="h-4 w-4" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
            </Button>
          </div>
          <DialogFooter>
            <Button onClick={() => setCreatedKey(null)}>Fechar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!revokeId}
        onOpenChange={(open) => !open && setRevokeId(null)}
        title="Revogar chave"
        description="Esta chave deixará de funcionar. Requisições com ela retornarão 401."
        onConfirm={async () => {
          if (revokeId) await revokeMutation.mutateAsync(revokeId);
        }}
        variant="destructive"
      />
    </>
  );
}

export default function Integracoes() {
  useMobilePageTitle("Integrações");
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { profile } = useAuth();

  const openDiagnostic = searchParams.get("openDiagnostic") === "1";
  const stepParam =
    searchParams.get("step") ??
    (openDiagnostic && nativeAiUiEnabled ? "preview" : "connect");
  const stepFromConfig = TAB_CONFIG.some((t) => t.id === stepParam) ? stepParam : "connect";
  // Passo oculto (nativo-only OU em desenvolvimento) cai de volta para "Conectar".
  const stepHidden = (id: string): boolean =>
    (!nativeAiUiEnabled && (NATIVE_AI_ONLY_STEPS as readonly string[]).includes(id)) ||
    isIntegrationTabHidden(id);
  const validStep = stepHidden(stepFromConfig) ? "connect" : stepFromConfig;

  const [webhookWarning, setWebhookWarning] = useState("");
  const [testTo, setTestTo] = useState("");
  const [testText, setTestText] = useState("");
  const [whatsappPhone, setWhatsappPhone] = useState("");
  const [waPolicyAccepted, setWaPolicyAccepted] = useState(false);
  /** Pareamento só depois do Conectar. Status "connecting" gravado não dispara o QR. */
  const [pairingActive, setPairingActive] = useState(false);
  const [portalLoading, setPortalLoading] = useState(false);

  const canUseWhatsAppAndNotifications = hasPro(profile);

  useEffect(() => {
    if (!canUseWhatsAppAndNotifications && validStep === "hours") {
      navigate("/app/configuracoes?open=hours", { replace: true });
    }
  }, [canUseWhatsAppAndNotifications, validStep, navigate]);

  useEffect(() => {
    const raw = searchParams.get("step");
    const diag = searchParams.get("openDiagnostic") === "1";
    const mustRedirect =
      (raw != null && stepHidden(raw)) || (diag && !nativeAiUiEnabled);
    if (!mustRedirect) return;
    const next = new URLSearchParams(searchParams);
    next.set("step", "connect");
    next.delete("openDiagnostic");
    navigate({ pathname: "/app/integracoes", search: next.toString() }, { replace: true });
    // stepHidden é puro e estável para o build; depende só de searchParams.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, navigate]);

  const { data: whatsappConnection, isLoading: whatsappLoading } = useQuery({
    queryKey: ["integrations", "whatsapp"],
    queryFn: () => whatsappApi.get(),
    enabled: canUseWhatsAppAndNotifications,
    retry: false,
  });

  const whatsappStatusQuery = useQuery({
    queryKey: ["integrations", "whatsapp", "status"],
    queryFn: () => whatsappApi.status(),
    enabled:
      canUseWhatsAppAndNotifications &&
      (pairingActive || whatsappConnection?.status === "connected"),
    retry: false,
    refetchInterval: (query) =>
      pairingActive && query.state.data?.status !== "connected" && !query.state.error
        ? 3000
        : false,
  });

  const { data: whatsappUsage } = useQuery({
    queryKey: ["integrations", "whatsapp", "usage"],
    queryFn: () => whatsappApi.getUsage(),
    enabled: !!whatsappConnection?.connected,
    retry: false,
  });

  const hasMultipleBarbershops = (profile?.barbershops?.length ?? 0) > 1;
  const { data: numberModeData, isLoading: numberModeLoading } = useQuery({
    queryKey: ["integrations", "whatsapp", "number-mode"],
    queryFn: () => whatsappApi.getNumberMode(),
    enabled: canUseWhatsAppAndNotifications && hasMultipleBarbershops,
    retry: false,
  });

  const numberModeMutation = useMutation({
    mutationFn: (body: { mode: "account_wide" | "per_branch"; primary_barbershop_id?: string | null }) =>
      whatsappApi.updateNumberMode(body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["integrations", "whatsapp", "number-mode"] });
      toastSuccess("Modo do número atualizado.");
    },
    onError: (e) =>
      toastError(e instanceof Error ? e.message : "Erro ao atualizar modo"),
  });

  useEffect(() => {
    if (profile?.barbershop_id) {
      try {
        setWaPolicyAccepted(
          localStorage.getItem(`navalhia_wa_policy_${profile.barbershop_id}_v1`) === "1"
        );
      } catch {
        setWaPolicyAccepted(false);
      }
    } else {
      setWaPolicyAccepted(false);
    }
  }, [profile?.barbershop_id]);

  const whatsappStartMutation = useMutation({
    mutationFn: (phone?: string) => whatsappApi.start(phone),
    onSuccess: (data) => {
      setPairingActive(data?.status !== "connected");
      queryClient.invalidateQueries({ queryKey: ["integrations", "whatsapp"] });
      queryClient.invalidateQueries({
        queryKey: ["integrations", "whatsapp", "status"],
      });
      if (data?.webhook_warning) setWebhookWarning(data.webhook_warning);
      else setWebhookWarning("");
    },
    onError: (e) => {
      setPairingActive(false);
      toastError(e instanceof Error ? e.message : "Erro ao conectar");
    },
  });

  const whatsappDisconnectMutation = useMutation({
    mutationFn: (_quiet?: boolean) => whatsappApi.disconnect(),
    onSuccess: (_data, quiet) => {
      setPairingActive(false);
      whatsappStartMutation.reset();
      queryClient.invalidateQueries({ queryKey: ["integrations", "whatsapp"] });
      queryClient.removeQueries({ queryKey: ["integrations", "whatsapp", "status"] });
      if (!quiet) toastSuccess("WhatsApp desconectado.");
    },
    onError: (e, quiet) => {
      if (!quiet) toastError(e instanceof Error ? e.message : "Erro ao desconectar");
    },
  });

  const whatsappSendTestMutation = useMutation({
    mutationFn: (params?: { number?: string; text?: string }) =>
      whatsappApi.sendTest(params),
    onSuccess: () => toastSuccess("Mensagem de teste enviada."),
    onError: (e) =>
      toastError(e instanceof Error ? e.message : "Erro ao enviar teste"),
  });

  const whatsappAssumeMutation = useMutation({
    mutationFn: () => whatsappApi.assume(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["integrations", "whatsapp"] });
      toastSuccess("IA pausada. Você pode atender manualmente.");
    },
    onError: (e) =>
      toastError(e instanceof Error ? e.message : "Erro ao pausar IA"),
  });

  const whatsappResumeMutation = useMutation({
    mutationFn: () => whatsappApi.resume(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["integrations", "whatsapp"] });
      toastSuccess("IA retomada.");
    },
    onError: (e) =>
      toastError(e instanceof Error ? e.message : "Erro ao retomar IA"),
  });

  const handleOpenBillingPortal = async () => {
    setPortalLoading(true);
    try {
      const { url } = await billingApi.createPortalSession();
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (e) {
      toastError(e instanceof Error ? e.message : "Erro ao abrir portal de cobrança");
    } finally {
      setPortalLoading(false);
    }
  };

  const handleStepChange = (v: string) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set("step", v);
      return next;
    });
  };

  const liveWhatsapp = whatsappStatusQuery.data;
  const whatsappConnected = liveWhatsapp
    ? liveWhatsapp.connected === true || liveWhatsapp.status === "connected"
    : !!whatsappConnection?.connected;

  if (!canUseWhatsAppAndNotifications) {
    return (
      <UpgradeGate featureName="Integrações" requiredPlan="pro" variant="page">
        <span className="sr-only">Requer upgrade</span>
      </UpgradeGate>
    );
  }

  const connectStepContent = (
    <ConnectTab
      loading={whatsappLoading}
      connection={whatsappConnection ?? null}
      statusData={
        pairingActive || whatsappStartMutation.isPending
          ? {
              status: whatsappStatusQuery.data?.status ?? whatsappStartMutation.data?.status ?? "connecting",
              connected: whatsappStatusQuery.data?.connected,
              qr: whatsappStatusQuery.data?.qr ?? whatsappStartMutation.data?.qr,
              pairingCode:
                whatsappStatusQuery.data?.pairingCode ?? whatsappStartMutation.data?.pairingCode,
            }
          : (whatsappStatusQuery.data ?? null)
      }
      usage={whatsappUsage ?? null}
      webhookWarning={webhookWarning}
      testTo={testTo}
      setTestTo={setTestTo}
      testText={testText}
      setTestText={setTestText}
      whatsappPhone={whatsappPhone}
      setWhatsappPhone={setWhatsappPhone}
      onAssume={() => whatsappAssumeMutation.mutate()}
      onResume={() => whatsappResumeMutation.mutate()}
      onStart={(phone) => {
        setPairingActive(false);
        whatsappStartMutation.mutate(phone);
      }}
      onDisconnect={() => whatsappDisconnectMutation.mutate(false)}
      pairingActive={pairingActive || whatsappStartMutation.isPending}
      onPairingExpired={() => {
        setPairingActive(false);
        whatsappStartMutation.reset();
        whatsappDisconnectMutation.mutate(true);
      }}
      onSendTest={(params) => whatsappSendTestMutation.mutate(params)}
      onOpenBillingPortal={
        canUseWhatsAppAndNotifications ? handleOpenBillingPortal : undefined
      }
      portalLoading={portalLoading}
      canUseWhatsApp={canUseWhatsAppAndNotifications}
      assumePending={whatsappAssumeMutation.isPending}
      resumePending={whatsappResumeMutation.isPending}
      startPending={whatsappStartMutation.isPending}
      disconnectPending={whatsappDisconnectMutation.isPending}
      sendTestPending={whatsappSendTestMutation.isPending}
      formatPhoneBR={formatPhoneBR}
      parsePhoneBR={parsePhoneBR}
      hasAcceptedPolicy={waPolicyAccepted}
      barbershopId={profile?.barbershop_id ?? null}
      connectionTimeoutSeconds={240}
      numberMode={
        numberModeData
          ? {
              mode: numberModeData.mode,
              primary_barbershop_id: numberModeData.primary_barbershop_id ?? null,
              barbershops: numberModeData.barbershops,
            }
          : null
      }
      onNumberModeChange={(mode, primaryBarbershopId) =>
        numberModeMutation.mutate({
          mode,
          primary_barbershop_id: mode === "account_wide" ? primaryBarbershopId ?? undefined : null,
        })
      }
      numberModeLoading={numberModeLoading}
      numberModeSaving={numberModeMutation.isPending}
    />
  );

  return (
    <div className="space-y-6">
      <div className="max-md:hidden">
        <h1 className="text-2xl font-semibold text-foreground">
          Integrações
        </h1>
        <p className="mt-1 flex items-center gap-1 text-muted-foreground">
          WhatsApp, horários e chaves.
          <InfoHint
            text={
              nativeAiUiEnabled
                ? "Conecte o WhatsApp, ajuste o assistente e use X-API-Key nas integrações."
                : "Conecte o WhatsApp e use X-API-Key nas integrações, como o n8n."
            }
          />
        </p>
      </div>

      <div className="rounded-xl border border-border/80 bg-card/50 overflow-hidden min-h-0">
        <WhatsAppSetupStepper
          connectStepContent={connectStepContent}
          apiKeysContent={<ApiKeysTab />}
          whatsappConnected={whatsappConnected}
          canUseWhatsApp={canUseWhatsAppAndNotifications}
          value={validStep}
          onValueChange={handleStepChange}
          openDiagnosticFromInbox={nativeAiUiEnabled && searchParams.get("openDiagnostic") === "1"}
          hiddenStepIds={[
            ...(nativeAiUiEnabled ? [] : NATIVE_AI_ONLY_STEPS),
            ...(showInDevelopmentFeatures ? [] : DEV_HIDDEN_INTEGRATION_TABS),
          ]}
          enabled
        />
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Link2, Loader2, Settings, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { whatsappApi } from "@/lib/api";
import { formatPhoneAsTyped, formatPhoneDisplay } from "@/lib/input-masks";
import { copyAndOpenWhatsApp, normalizeBrazilWhatsApp } from "@/lib/onboarding-flow";

type Props = {
  initialPhone: string;
  onConnected: () => void;
  /** Expõe o estado ao shell (rodapé "Concluir"). */
  onStateChange?: (s: { connected: boolean }) => void;
};

const GUIDE = [
  { icon: Settings, text: "Abra Configurações" },
  { icon: Smartphone, text: "Dispositivos conectados › Conectar dispositivo" },
  { icon: Link2, text: "Conectar com número de telefone e cole o código" },
];

export function WhatsAppPairingStep({ initialPhone, onConnected, onStateChange }: Props) {
  const [phone, setPhone] = useState(() => formatPhoneDisplay(initialPhone));
  const [code, setCode] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [connected, setConnected] = useState(false);
  const doneRef = useRef(false);

  useEffect(() => {
    onStateChange?.({ connected });
  }, [connected, onStateChange]);

  useEffect(() => {
    if (!code || connected) return;
    const id = setInterval(async () => {
      try {
        const s = await whatsappApi.status();
        if (s.connected || s.status === "connected") {
          setConnected(true);
          if (!doneRef.current) {
            doneRef.current = true;
            onConnected();
          }
        } else if (s.pairingCode && s.pairingCode !== code) {
          setCode(s.pairingCode);
        }
      } catch {
        /* tenta de novo no próximo ciclo */
      }
    }, 3000);
    return () => clearInterval(id);
  }, [code, connected, onConnected]);

  const normalized = normalizeBrazilWhatsApp(phone);

  const generate = async () => {
    if (!normalized) {
      setError("Informe o número com DDD.");
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const res = await whatsappApi.start(normalized);
      if (res.pairingCode) {
        setCode(res.pairingCode);
        setCopied(false);
      } else {
        setError("Não foi possível gerar o código. Tente de novo.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao gerar o código.");
    } finally {
      setLoading(false);
    }
  };

  const copyAndOpen = async () => {
    if (!code) return;
    const { copied: ok } = await copyAndOpenWhatsApp(code);
    setCopied(ok);
  };

  if (connected) {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-primary/40 bg-primary/10 p-4" role="status">
        <Check className="h-6 w-6 text-primary" />
        <p className="font-medium">WhatsApp conectado!</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <label htmlFor="onb-pair-phone" className="text-sm text-muted-foreground">
          Número do WhatsApp da barbearia
        </label>
        <Input
          id="onb-pair-phone"
          inputMode="tel"
          autoComplete="tel"
          value={phone}
          onChange={(e) => setPhone(formatPhoneAsTyped(e.target.value))}
          placeholder="(45) 99999-9999"
          className="h-12 text-base"
        />
      </div>
      {!code ? (
        <Button type="button" onClick={generate} disabled={loading} className="min-h-12 w-full text-base">
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Gerar código"}
        </Button>
      ) : (
        <div className="space-y-4">
          <div
            className="rounded-xl border border-border bg-card p-5 text-center font-mono text-3xl font-semibold tracking-[0.3em]"
            aria-label="Código de pareamento"
            data-testid="pairing-code"
          >
            {code}
          </div>
          <Button type="button" onClick={copyAndOpen} className="min-h-12 w-full gap-2 text-base">
            {copied ? <Check className="h-5 w-5" /> : <Copy className="h-5 w-5" />}
            {copied ? "Código copiado!" : "Copiar código e abrir WhatsApp"}
          </Button>
          <ol className="space-y-2">
            {GUIDE.map((g, i) => (
              <li key={g.text} className="flex items-center gap-3 rounded-lg border border-border bg-card/60 p-3 text-sm">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
                  <g.icon className="h-4 w-4" />
                </span>
                <span>
                  <span className="mr-1 text-muted-foreground">{i + 1}.</span>
                  {g.text}
                </span>
              </li>
            ))}
          </ol>
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-3 w-3 animate-spin" /> Aguardando conexão...
          </p>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { MessageCircle, Mail, ArrowLeft } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { SupportContactLine } from "@/components/SupportContact";
import { authApi, type OtpChannel, type OtpIdentifier } from "@/lib/api";
import { formatPhoneAsTyped } from "@/lib/input-masks";
import { toastError, toastSuccess } from "@/lib/toast-helpers";

const dialogClass =
  "gap-0 overflow-hidden rounded-2xl border-white/10 bg-[#0e0e0e] p-0 text-white shadow-[0_0_80px_hsl(239_84%_62%/0.22)] sm:max-w-md [&>button]:top-3 [&>button]:flex [&>button]:h-11 [&>button]:w-11 [&>button]:items-center [&>button]:justify-center [&>button]:text-white [&>button]:opacity-80 [&>button]:hover:bg-white/10 [&>button]:hover:opacity-100";

const primaryBtn =
  "lp-shimmer relative w-full overflow-hidden rounded-xl bg-primary py-3 text-sm font-semibold text-white shadow-[0_0_28px_hsl(239_84%_62%/0.55),0_0_0_1px_hsl(270_80%_72%/0.95)] disabled:cursor-not-allowed disabled:opacity-60";

const secondaryBtn =
  "mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 py-3 text-sm font-medium text-white/70 transition-all hover:border-white/30 hover:bg-white/5 hover:text-white disabled:opacity-60";

type Step = "whatsapp" | "email" | "code";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialEmail?: string;
  fieldClass?: string;
}

/** Validação leve no cliente: DDD + número (10 ou 11 dígitos), com ou sem DDI 55. O backend valida de novo. */
export function isPlausibleBrPhone(value: string): boolean {
  const digits = value.replace(/\D/g, "");
  const national = (digits.length === 12 || digits.length === 13) && digits.startsWith("55") ? digits.slice(2) : digits;
  return national.length === 10 || national.length === 11;
}

/** Mensagem específica por código/status do backend; cai para a mensagem do servidor e depois para uma genérica. */
export function recoveryErrorMessage(err: unknown, via: OtpChannel): string {
  const e = (err ?? {}) as { status?: number; code?: string; message?: string };
  if (e.code === "ACCOUNT_NOT_FOUND" || e.status === 404) {
    return via === "whatsapp"
      ? "Não encontramos uma conta com esse número de WhatsApp. Confira o número ou tente recuperar pelo e-mail."
      : "Não encontramos uma conta com esse e-mail. Confira o endereço digitado.";
  }
  if (e.code === "AMBIGUOUS_PHONE" || e.status === 409) {
    return "Esse WhatsApp está vinculado a mais de uma conta. Recupere o acesso pelo e-mail da conta.";
  }
  if (e.code === "OTP_RATE_LIMITED" || e.status === 429) {
    return "Muitas tentativas. Aguarde alguns minutos antes de pedir um novo código ou use o código que já enviamos.";
  }
  if (typeof e.message === "string" && e.message.trim() && e.status !== undefined && e.status < 500) return e.message;
  return "Não foi possível enviar o código. Tente novamente em alguns minutos.";
}

export function PasswordRecoveryDialog({ open, onOpenChange, initialEmail = "", fieldClass }: Props) {
  const [step, setStep] = useState<Step>("whatsapp");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState(initialEmail);
  /** Por onde o código foi pedido (define o identificador usado na verificação). */
  const [requestedVia, setRequestedVia] = useState<OtpChannel>("whatsapp");
  const [sentChannel, setSentChannel] = useState<OtpChannel>("whatsapp");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [focusTick, setFocusTick] = useState(0);
  const otpRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (step !== "code") return;
    const t = setTimeout(() => otpRef.current?.focus(), 0);
    return () => clearTimeout(t);
  }, [step, focusTick]);

  const input = fieldClass ?? "mt-1 h-14 rounded-xl border-white/15 bg-white/5 px-4 text-base text-white placeholder:text-white/30";

  const identifier = (): OtpIdentifier =>
    requestedVia === "whatsapp" ? { phone: phone.trim() } : { email: email.trim() };

  const reset = () => {
    setStep("whatsapp");
    setCode("");
    setNewPassword("");
    setRequestError(null);
  };

  const handleClose = (o: boolean) => {
    if (!o) reset();
    onOpenChange(o);
  };

  const requestCode = async (via: OtpChannel) => {
    if (via === "whatsapp") {
      if (!phone.trim()) {
        toastError("Informe o número de WhatsApp vinculado à conta.");
        return;
      }
      if (!isPlausibleBrPhone(phone)) {
        toastError("Número inválido. Informe DDD + número, ex.: (11) 98888-7777.");
        return;
      }
    } else if (!email.trim()) {
      toastError("Informe o e-mail da conta.");
      return;
    }
    setRequestedVia(via);
    setRequestError(null);
    setLoading(true);
    try {
      const id: OtpIdentifier = via === "whatsapp" ? { phone: phone.trim() } : { email: email.trim() };
      const res = await authApi.requestOtp(id, via);
      setSentChannel(res.channel);
      setCode("");
      setStep("code");
      setFocusTick((n) => n + 1);
      toastSuccess(
        res.channel === "whatsapp"
          ? "Enviamos um código de 6 dígitos para o seu WhatsApp."
          : "Enviamos um código de 6 dígitos para o seu e-mail.",
      );
    } catch (err) {
      const msg = recoveryErrorMessage(err, via);
      setRequestError(msg);
      toastError(msg);
    } finally {
      setLoading(false);
    }
  };

  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (code.length !== 6) {
      toastError("Digite os 6 dígitos do código.");
      return;
    }
    if (newPassword.length < 8) {
      toastError("A nova senha precisa ter no mínimo 8 caracteres.");
      return;
    }
    setLoading(true);
    try {
      await authApi.verifyOtp(identifier(), code, newPassword);
      toastSuccess("Senha redefinida. Entre com a nova senha.");
      handleClose(false);
    } catch (err) {
      toastError("Código incorreto ou expirado", err, "Confira os 6 dígitos ou peça um novo código.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className={dialogClass}>
        <div className="px-6 pb-6 pt-6">
          <img src="/navalhia-logo-header.png" alt="" className="mb-5 h-8 w-auto object-contain" aria-hidden />

          {step === "whatsapp" ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void requestCode("whatsapp");
              }}
            >
              <DialogHeader className="mb-5 space-y-2 text-left">
                <DialogTitle className="font-display text-2xl font-bold leading-tight text-white">
                  Recuperar acesso
                </DialogTitle>
                <DialogDescription className="text-sm text-white/55">
                  Informe o <strong className="text-white/80">número de WhatsApp vinculado à sua conta</strong>. Enviaremos um
                  código de 6 dígitos no WhatsApp, válido por 10 minutos.
                </DialogDescription>
              </DialogHeader>

              <Label htmlFor="rec-phone" className="text-white/80">WhatsApp vinculado à conta</Label>
              <Input
                id="rec-phone"
                type="tel"
                inputMode="tel"
                value={phone}
                onChange={(e) => setPhone(formatPhoneAsTyped(e.target.value))}
                placeholder="(11) 98888-7777"
                autoComplete="tel"
                maxLength={20}
                className={input}
              />

              {requestError && (
                <p role="alert" className="mt-3 text-sm text-red-400">
                  {requestError}
                </p>
              )}

              <button type="submit" disabled={loading} className={`mt-6 flex items-center justify-center gap-2 ${primaryBtn}`}>
                <span className="absolute inset-0 bg-gradient-to-r from-primary to-violet-500" />
                <MessageCircle className="relative z-10 h-4 w-4" />
                <span className="relative z-10">{loading ? "Enviando..." : "Receber código no WhatsApp"}</span>
              </button>

              <button type="button" disabled={loading} onClick={() => setStep("email")} className={secondaryBtn}>
                <Mail className="h-4 w-4" />
                Receber por e-mail
              </button>

              <SupportContactLine className="mt-5 text-xs text-white/45" />
            </form>
          ) : step === "email" ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void requestCode("email");
              }}
            >
              <button
                type="button"
                onClick={() => setStep("whatsapp")}
                className="mb-3 inline-flex items-center gap-1 text-sm text-white/55 hover:text-white"
              >
                <ArrowLeft className="h-4 w-4" /> Usar WhatsApp
              </button>
              <DialogHeader className="mb-5 space-y-2 text-left">
                <DialogTitle className="font-display text-2xl font-bold leading-tight text-white">
                  Receber por e-mail
                </DialogTitle>
                <DialogDescription className="text-sm text-white/55">
                  Informe o e-mail da conta. Enviaremos um código de 6 dígitos, válido por 10 minutos.
                </DialogDescription>
              </DialogHeader>

              <Label htmlFor="rec-email" className="text-white/80">E-mail da conta</Label>
              <Input
                id="rec-email"
                type="email"
                inputMode="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="seu@email.com"
                autoComplete="email"
                className={input}
              />

              {requestError && (
                <p role="alert" className="mt-3 text-sm text-red-400">
                  {requestError}
                </p>
              )}

              <button type="submit" disabled={loading} className={`mt-6 flex items-center justify-center gap-2 ${primaryBtn}`}>
                <span className="absolute inset-0 bg-gradient-to-r from-primary to-violet-500" />
                <Mail className="relative z-10 h-4 w-4" />
                <span className="relative z-10">{loading ? "Enviando..." : "Enviar código por e-mail"}</span>
              </button>

              <SupportContactLine className="mt-5 text-xs text-white/45" />
            </form>
          ) : (
            <form onSubmit={verify}>
              <button
                type="button"
                onClick={reset}
                className="mb-3 inline-flex items-center gap-1 text-sm text-white/55 hover:text-white"
              >
                <ArrowLeft className="h-4 w-4" /> Voltar
              </button>
              <DialogHeader className="mb-5 space-y-2 text-left">
                <DialogTitle className="font-display text-2xl font-bold leading-tight text-white">
                  Digite o código
                </DialogTitle>
                <DialogDescription className="text-sm text-white/55">
                  {sentChannel === "whatsapp"
                    ? "Enviamos um código de 6 dígitos para o seu WhatsApp. Use o botão \"Copiar código\" da mensagem."
                    : "Enviamos um código de 6 dígitos para o seu e-mail. Confira também o spam."}
                  {" "}Ele vale por 10 minutos.
                </DialogDescription>
              </DialogHeader>

              <div className="flex justify-center">
                <InputOTP ref={otpRef} autoFocus maxLength={6} value={code} onChange={setCode} inputMode="numeric" autoComplete="one-time-code">
                  <InputOTPGroup>
                    <InputOTPSlot index={0} />
                    <InputOTPSlot index={1} />
                    <InputOTPSlot index={2} />
                    <InputOTPSlot index={3} />
                    <InputOTPSlot index={4} />
                    <InputOTPSlot index={5} />
                  </InputOTPGroup>
                </InputOTP>
              </div>

              {requestError && (
                <p role="alert" className="mt-3 text-center text-sm text-red-400">
                  {requestError}
                </p>
              )}

              <div className="mt-5">
                <Label htmlFor="rec-new-password" className="text-white/80">Nova senha</Label>
                <PasswordInput
                  id="rec-new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  minLength={8}
                  autoComplete="new-password"
                  className={input}
                />
              </div>

              <button type="submit" disabled={loading} className={`mt-6 ${primaryBtn}`}>
                <span className="absolute inset-0 bg-gradient-to-r from-primary to-violet-500" />
                <span className="relative z-10">{loading ? "Salvando..." : "Salvar nova senha"}</span>
              </button>

              <button
                type="button"
                disabled={loading}
                onClick={async () => {
                  setCode("");
                  await requestCode(requestedVia);
                  setFocusTick((n) => n + 1);
                }}
                className="mt-3 w-full text-center text-sm text-white/55 underline decoration-white/20 underline-offset-4 hover:text-white disabled:opacity-60"
              >
                Reenviar código
              </button>
            </form>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

import { useState } from "react";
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
import { authApi, type OtpChannel } from "@/lib/api";
import { toastError, toastSuccess } from "@/lib/toast-helpers";

const dialogClass =
  "gap-0 overflow-hidden rounded-2xl border-white/10 bg-[#0e0e0e] p-0 text-white shadow-[0_0_80px_hsl(239_84%_62%/0.22)] sm:max-w-md [&>button]:top-3 [&>button]:flex [&>button]:h-11 [&>button]:w-11 [&>button]:items-center [&>button]:justify-center [&>button]:text-white [&>button]:opacity-80 [&>button]:hover:bg-white/10 [&>button]:hover:opacity-100";

const primaryBtn =
  "lp-shimmer relative w-full overflow-hidden rounded-xl bg-primary py-3 text-sm font-semibold text-white shadow-[0_0_28px_hsl(239_84%_62%/0.55),0_0_0_1px_hsl(270_80%_72%/0.95)] disabled:cursor-not-allowed disabled:opacity-60";

type Step = "method" | "code";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialEmail?: string;
  fieldClass?: string;
}

export function PasswordRecoveryDialog({ open, onOpenChange, initialEmail = "", fieldClass }: Props) {
  const [step, setStep] = useState<Step>("method");
  const [email, setEmail] = useState(initialEmail);
  const [channel, setChannel] = useState<OtpChannel>("whatsapp");
  const [sentMask, setSentMask] = useState<string | null>(null);
  const [sentChannel, setSentChannel] = useState<OtpChannel>("whatsapp");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const input = fieldClass ?? "mt-1 h-14 rounded-xl border-white/15 bg-white/5 px-4 text-base text-white placeholder:text-white/30";

  const reset = () => {
    setStep("method");
    setCode("");
    setNewPassword("");
    setSentMask(null);
  };

  const handleClose = (o: boolean) => {
    if (!o) reset();
    onOpenChange(o);
  };

  const requestCode = async (ch: OtpChannel) => {
    const trimmed = email.trim();
    if (!trimmed) {
      toastError("Informe o e-mail da conta.");
      return;
    }
    setChannel(ch);
    setLoading(true);
    try {
      const res = await authApi.requestOtp(trimmed, ch);
      setSentMask(res.destination_mask);
      setSentChannel(res.channel);
      setStep("code");
      if (res.channel === "whatsapp") {
        toastSuccess(`Código enviado no WhatsApp${res.destination_mask ? ` ${res.destination_mask}` : ""}. Confira suas mensagens.`);
      } else {
        toastSuccess(`Se houver uma conta, enviamos um código por e-mail${res.destination_mask ? ` para ${res.destination_mask}` : ""}. Confira também o spam.`);
      }
    } catch (err) {
      toastError("Não foi possível enviar o código. Tente novamente em alguns minutos.", err);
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
      await authApi.verifyOtp(email.trim(), code, newPassword);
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

          {step === "method" ? (
            <>
              <DialogHeader className="mb-5 space-y-2 text-left">
                <DialogTitle className="font-display text-2xl font-bold leading-tight text-white">
                  Recuperar acesso
                </DialogTitle>
                <DialogDescription className="text-sm text-white/55">
                  Receba um código no seu <strong className="text-white/80">WhatsApp</strong> para definir uma nova senha. Preferir e-mail? Dá também.
                </DialogDescription>
              </DialogHeader>

              <Label htmlFor="rec-email" className="text-white/80">E-mail da conta</Label>
              <Input
                id="rec-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="seu@email.com"
                autoComplete="email"
                className={input}
              />

              <button
                type="button"
                disabled={loading}
                onClick={() => requestCode("whatsapp")}
                className={`mt-6 flex items-center justify-center gap-2 ${primaryBtn}`}
              >
                <span className="absolute inset-0 bg-gradient-to-r from-primary to-violet-500" />
                <MessageCircle className="relative z-10 h-4 w-4" />
                <span className="relative z-10">{loading && channel === "whatsapp" ? "Enviando..." : "Receber código no WhatsApp"}</span>
              </button>

              <button
                type="button"
                disabled={loading}
                onClick={() => requestCode("email")}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 py-3 text-sm font-medium text-white/70 transition-all hover:border-white/30 hover:bg-white/5 hover:text-white disabled:opacity-60"
              >
                <Mail className="h-4 w-4" />
                {loading && channel === "email" ? "Enviando..." : "Receber por e-mail"}
              </button>

              <SupportContactLine className="mt-5 text-xs text-white/45" />
            </>
          ) : (
            <form onSubmit={verify}>
              <button
                type="button"
                onClick={reset}
                className="mb-3 inline-flex items-center gap-1 text-sm text-white/55 hover:text-white"
              >
                <ArrowLeft className="h-4 w-4" /> Trocar método
              </button>
              <DialogHeader className="mb-5 space-y-2 text-left">
                <DialogTitle className="font-display text-2xl font-bold leading-tight text-white">
                  Digite o código
                </DialogTitle>
                <DialogDescription className="text-sm text-white/55">
                  Enviamos um código de 6 dígitos {sentChannel === "whatsapp" ? "no WhatsApp" : "por e-mail"}
                  {sentMask ? ` ${sentMask}` : ""}. Ele vale por 10 minutos.
                </DialogDescription>
              </DialogHeader>

              <div className="flex justify-center">
                <InputOTP maxLength={6} value={code} onChange={setCode} inputMode="numeric">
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
                onClick={() => requestCode(sentChannel)}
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

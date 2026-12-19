import crypto from "node:crypto";
import { config } from "../config.js";
import { sendText, sendMenu } from "../integrations/uazapi/client.js";
import { brPhoneMatchKeys, canonicalizeBrPhoneDigits, normalizeDigits } from "./phone-match.js";
import { parsePublicPhone } from "./phone-validate.js";

/** OTP de 6 dígitos, expiração curta e limite de tentativas. */
export const OTP_LENGTH = 6;
export const OTP_TTL_MINUTES = 10;
export const OTP_MAX_ATTEMPTS = 5;
/** Máximo de pedidos por conta numa janela curta (anti-spam). */
export const OTP_REQUEST_WINDOW_MINUTES = 15;
export const OTP_MAX_REQUESTS_PER_WINDOW = 4;
/** Intervalo mínimo entre envios quando não há código ativo (expirou ou foi usado). */
export const OTP_RESEND_COOLDOWN_SECONDS = 60;

export type OtpChannel = "whatsapp" | "email";

/** Gera um código numérico de 6 dígitos (criptograficamente seguro, com zeros à esquerda). */
export function generateOtpCode(): string {
  const n = crypto.randomInt(0, 10 ** OTP_LENGTH);
  return String(n).padStart(OTP_LENGTH, "0");
}

/**
 * Hash do código ligado à conta e a um segredo do servidor (nunca exposto).
 * Usa o JWT secret como pepper server-side — o código em claro nunca é persistido.
 */
export function hashOtp(code: string, profileId: string): string {
  return crypto
    .createHmac("sha256", config.jwtSecret)
    .update(`${profileId}:${code}`)
    .digest("hex");
}

/** Comparação em tempo constante do código informado contra o hash salvo. */
export function verifyOtpHash(code: string, profileId: string, storedHash: string): boolean {
  const candidate = hashOtp(code, profileId);
  const a = Buffer.from(candidate, "hex");
  const b = Buffer.from(storedHash, "hex");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** True quando o código tem exatamente 6 dígitos numéricos. */
export function isValidOtpFormat(code: string): boolean {
  return new RegExp(`^\\d{${OTP_LENGTH}}$`).test(code);
}

/** Mascara um telefone para feedback: "5545988432998" -> "+55 ••• ••2998". */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 4) return "•••";
  const last4 = digits.slice(-4);
  const ddi = digits.startsWith("55") ? "+55" : `+${digits.slice(0, 2)}`;
  return `${ddi} ••• ••${last4}`;
}

/** Mascara um e-mail para feedback: "ana@gmail.com" -> "a••@gmail.com". */
export function maskEmail(email: string): string {
  const [user, domain] = email.split("@");
  if (!domain) return "•••";
  const head = user.slice(0, 1);
  return `${head}${"•".repeat(Math.max(1, user.length - 1))}@${domain}`;
}

export type OtpTemplateInput = { code: string; ttlMinutes?: number };

/**
 * Mensagem enviada ao WhatsApp com o código. Texto exato pedido pelo produto (nada além disso):
 * "Seu código de verificação é 449195, válido por 10 minutos. Para sua segurança, não o compartilhe."
 */
export function buildOtpMessage({ code, ttlMinutes = OTP_TTL_MINUTES }: OtpTemplateInput): string {
  return `Seu código de verificação é ${code}, válido por ${ttlMinutes} minutos. Para sua segurança, não o compartilhe.`;
}

/** Rótulo do botão interativo que copia o código. */
export const OTP_COPY_BUTTON_LABEL = "Copiar código";

/**
 * Botão de cópia da Uazapi v2 (POST /send/menu, type "button"): "texto|copy:valor".
 * Mesmo formato já usado no botão "Copiar chave" do PIX e documentado em
 * https://docs.uazapi.com/reference/sendMenu.md ("texto|copy:código").
 */
export function otpCopyChoice(code: string): string {
  return `${OTP_COPY_BUTTON_LABEL}|copy:${code}`;
}

export type ParsedRecoveryPhone =
  | { ok: true; digits: string; keys: string[]; sendTo: string }
  | { ok: false; reason: string };

/**
 * Valida e normaliza o número informado na recuperação de senha.
 * Aceita máscara, com ou sem DDI 55 e com ou sem nono dígito.
 * - `keys`: formas equivalentes (brPhoneMatchKeys) para achar a conta no banco;
 * - `sendTo`: número canônico com 55 para enviar pela Uazapi.
 */
export function parseRecoveryPhone(raw: unknown): ParsedRecoveryPhone {
  const parsed = parsePublicPhone(raw);
  if (!parsed.ok) return { ok: false, reason: parsed.reason };
  const digits = normalizeDigits(parsed.digits);
  const keys = brPhoneMatchKeys(digits);
  const sendTo = canonicalizeBrPhoneDigits(digits) ?? digits;
  return { ok: true, digits, keys, sendTo };
}

/** True quando a instância Uazapi de OTP está configurada por env (sem revelar o token). */
export function isWhatsappOtpConfigured(): boolean {
  return Boolean(config.uazapiOtpInstanceToken && config.uazapiBaseUrl);
}

export type OtpWhatsappDelivery = "button" | "text";

/**
 * Envia o OTP pelo WhatsApp via instância Uazapi dedicada (token lido só de env).
 * Tenta primeiro a mensagem exata com o botão "Copiar código" (POST /send/menu).
 * Se o endpoint de botão falhar, envia a mesma mensagem exata como texto simples (POST /send/text).
 * Lança se a instância não estiver configurada ou se os dois envios falharem — o chamador decide o fallback.
 * Nunca registra o código OTP em log.
 */
export async function sendOtpViaWhatsapp(phone: string, code: string): Promise<OtpWhatsappDelivery> {
  if (!isWhatsappOtpConfigured()) {
    throw new Error("WhatsApp OTP instance not configured");
  }
  const text = buildOtpMessage({ code });
  const number = canonicalizeBrPhoneDigits(phone) ?? phone;
  try {
    await sendMenu({
      token: config.uazapiOtpInstanceToken,
      number,
      text,
      choices: [otpCopyChoice(code)],
    });
    return "button";
  } catch (err) {
    console.warn(
      "[auth/otp] botão \"Copiar código\" recusado pela Uazapi, enviando texto simples:",
      err instanceof Error ? err.message : "failed",
    );
  }
  await sendText({
    token: config.uazapiOtpInstanceToken,
    number,
    text,
  });
  return "text";
}

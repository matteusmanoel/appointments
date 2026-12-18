import crypto from "node:crypto";
import { config } from "../config.js";
import { sendText } from "../integrations/uazapi/client.js";

/** OTP de 6 dígitos, expiração curta e limite de tentativas. */
export const OTP_LENGTH = 6;
export const OTP_TTL_MINUTES = 10;
export const OTP_MAX_ATTEMPTS = 5;
/** Máximo de pedidos por conta numa janela curta (anti-spam). */
export const OTP_REQUEST_WINDOW_MINUTES = 15;
export const OTP_MAX_REQUESTS_PER_WINDOW = 4;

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

/** Mensagem enviada ao WhatsApp com o código (pt-BR, sem termos proibidos). */
export function buildOtpMessage({ code, ttlMinutes = OTP_TTL_MINUTES }: OtpTemplateInput): string {
  return (
    `*NavalhIA* — recuperação de acesso\n\n` +
    `Seu código é *${code}*.\n` +
    `Ele vale por ${ttlMinutes} minutos. Não compartilhe com ninguém.\n\n` +
    `Se você não pediu, ignore esta mensagem.`
  );
}

/** True quando a instância Uazapi de OTP está configurada por env (sem revelar o token). */
export function isWhatsappOtpConfigured(): boolean {
  return Boolean(config.uazapiOtpInstanceToken && config.uazapiBaseUrl);
}

/**
 * Envia o OTP pelo WhatsApp via instância Uazapi dedicada (token lido só de env).
 * Lança se a instância não estiver configurada — o chamador decide o fallback por e-mail.
 */
export async function sendOtpViaWhatsapp(phone: string, code: string): Promise<void> {
  if (!isWhatsappOtpConfigured()) {
    throw new Error("WhatsApp OTP instance not configured");
  }
  await sendText({
    token: config.uazapiOtpInstanceToken,
    number: phone,
    text: buildOtpMessage({ code }),
  });
}

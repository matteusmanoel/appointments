/**
 * Allowlist / blocklist de números para a IA do WhatsApp.
 *
 * - "all" (padrão): a IA atende qualquer número.
 * - "allowlist": a IA só atende números em allowed_phones.
 * - "blocklist": a IA atende todos, exceto os números em blocked_phones.
 *
 * O match é tolerante ao nono dígito brasileiro, porque o WhatsApp muitas vezes
 * entrega JIDs sem o 9 (ex.: 554588230845 == 5545988230845).
 */
import { brPhoneMatchKeys, normalizeDigits } from "./phone-match.js";

export type PhoneAccessMode = "all" | "allowlist" | "blocklist";

export interface PhoneAccessSettings {
  phone_access_mode?: string | null;
  allowed_phones?: string[] | null;
  blocked_phones?: string[] | null;
}

export type PhoneAccessResult =
  | { allowed: true; reason?: undefined }
  | { allowed: false; reason: "not_in_allowlist" | "in_blocklist" };

export const PHONE_ACCESS_MODES: readonly PhoneAccessMode[] = ["all", "allowlist", "blocklist"];

export function isPhoneAccessMode(v: unknown): v is PhoneAccessMode {
  return typeof v === "string" && (PHONE_ACCESS_MODES as readonly string[]).includes(v);
}

/**
 * Normaliza uma entrada da lista: remove sufixo de JID (@s.whatsapp.net, :device),
 * mantém só dígitos, prefixa "55" quando há 10 ou 11 dígitos nacionais BR.
 * Retorna null se sobrar menos de 8 dígitos ou mais de 15 (limite E.164).
 */
export function normalizeAccessPhone(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  let s = String(raw).trim();
  if (!s) return null;
  const at = s.indexOf("@");
  if (at >= 0) s = s.slice(0, at);
  const colon = s.indexOf(":");
  if (colon >= 0) s = s.slice(0, colon);
  let digits = normalizeDigits(s);
  // Prefixo internacional "00" (ex.: 0055 45 ...).
  if (digits.startsWith("00") && digits.length >= 12) digits = digits.slice(2);
  if (digits.length < 8 || digits.length > 15) return null;
  if (digits.length === 10 || digits.length === 11) digits = "55" + digits;
  return digits;
}

/** Normaliza uma lista: descarta inválidos e duplicados, preservando a ordem. */
export function normalizeAccessPhoneList(list: readonly unknown[] | null | undefined): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of list ?? []) {
    if (typeof item !== "string" && typeof item !== "number") continue;
    const n = normalizeAccessPhone(String(item));
    if (!n || seen.has(n)) continue;
    seen.add(n);
    out.push(n);
  }
  return out;
}

/**
 * Formas equivalentes de um número para comparação (com/sem DDI 55, com/sem nono dígito BR).
 */
export function phoneVariantsForMatch(digits: string): Set<string> {
  const variants = new Set<string>();
  const normalized = normalizeAccessPhone(digits) ?? normalizeDigits(digits);
  if (!normalized) return variants;
  variants.add(normalized);
  const raw = normalizeDigits(digits);
  if (raw) variants.add(raw);
  for (const k of brPhoneMatchKeys(normalized)) variants.add(k);
  for (const k of brPhoneMatchKeys(raw)) variants.add(k);
  return variants;
}

function matchesAny(senderVariants: Set<string>, list: readonly string[] | null | undefined): boolean {
  for (const entry of list ?? []) {
    if (typeof entry !== "string" && typeof entry !== "number") continue;
    const entryVariants = phoneVariantsForMatch(String(entry));
    for (const v of entryVariants) {
      if (senderVariants.has(v)) return true;
    }
  }
  return false;
}

/** Decide se a IA pode interagir com o número remetente, conforme o modo configurado. */
export function isPhoneAllowedForAi(senderPhone: string, settings: PhoneAccessSettings | null | undefined): PhoneAccessResult {
  const mode = settings?.phone_access_mode;
  if (mode !== "allowlist" && mode !== "blocklist") return { allowed: true };

  const senderVariants = phoneVariantsForMatch(senderPhone ?? "");
  if (mode === "allowlist") {
    if (senderVariants.size > 0 && matchesAny(senderVariants, settings?.allowed_phones)) return { allowed: true };
    return { allowed: false, reason: "not_in_allowlist" };
  }
  if (senderVariants.size > 0 && matchesAny(senderVariants, settings?.blocked_phones)) {
    return { allowed: false, reason: "in_blocklist" };
  }
  return { allowed: true };
}

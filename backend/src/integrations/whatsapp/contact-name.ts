/**
 * Nome de exibição do contato no WhatsApp (whatsapp_contact_name).
 *
 * A Uazapi manda o nome em campos diferentes conforme a versão/evento
 * (message.senderName, chat.wa_name, chat.name, pushName...). Alguns desses
 * campos podem vir com URL (ex.: link de foto) ou com o próprio número/JID quando o
 * contato não tem nome público — esses valores nunca devem ser gravados como nome.
 */

export const WHATSAPP_CONTACT_NAME_MAX_LEN = 120;

const URL_RE =
  /(?:https?:\/\/|ftp:\/\/|www\.|\b[a-z0-9-]+\.(?:com|net|org|br|io|dev|app|me|co|gg)(?:\.[a-z]{2})?(?:\/|\b))/i;
// Caracteres de controle e formatação invisível (zero-width, BOM, marcas bidi).
const INVISIBLE_RE = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g;

/**
 * Devolve o nome limpo (trim, sem invisíveis, espaços colapsados, máx. 120 chars)
 * ou null quando o valor não é um nome utilizável: vazio, URL, telefone ou JID.
 */
export function sanitizeWhatsAppContactName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  let s = value.replace(INVISIBLE_RE, " ").replace(/\s+/g, " ").trim();
  if (!s) return null;
  if (URL_RE.test(s)) return null;
  if (s.includes("@")) return null; // JID (5545...@s.whatsapp.net), e-mail etc.
  // Telefone "puro": só dígitos e pontuação de telefone (+, -, (), ., espaços).
  if (/^[+\d\s().\-–]+$/.test(s) && s.replace(/\D/g, "").length >= 6) return null;
  // Precisa ter pelo menos uma letra ou emoji.
  if (!/\p{L}/u.test(s) && !/\p{Extended_Pictographic}/u.test(s)) return null;
  if (s.length > WHATSAPP_CONTACT_NAME_MAX_LEN) s = s.slice(0, WHATSAPP_CONTACT_NAME_MAX_LEN).trim();
  return s || null;
}

const asRecord = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;

function pick(obj: Record<string, unknown> | undefined, keys: string[]): unknown[] {
  if (!obj) return [];
  return keys.map((k) => obj[k]);
}

const MESSAGE_NAME_KEYS = [
  "senderName",
  "sender_name",
  "SenderName",
  "pushName",
  "push_name",
  "PushName",
  "notifyName",
  "notify",
];

// No chat, o nome do perfil do WhatsApp (wa_name) vem antes do nome salvo na agenda
// (wa_contactName); "name" é o nome consolidado da Uazapi (último recurso).
const CHAT_NAME_KEYS = ["wa_name", "wa_pushName", "pushName", "senderName", "wa_contactName", "name"];

/**
 * Extrai o nome real do contato de um payload de webhook da Uazapi.
 * Ordem: message.senderName → message.pushName → chat.wa_name → chat.wa_contactName → chat.name
 * (e variantes), nas formas de envelope já tratadas em parseUazapiInbound
 * (raiz, data.message, event.message). Devolve o primeiro valor válido após sanitização.
 */
export function extractUazapiContactName(body: unknown): string | null {
  const root = asRecord(body);
  if (!root) return null;
  const data = asRecord(root.data);
  const event = asRecord(root.event);
  const messages = [asRecord(data?.message), asRecord(root.message), asRecord(event?.message)];
  const chats = [asRecord(root.chat), asRecord(data?.chat), asRecord(event?.chat)];

  const candidates: unknown[] = [];
  for (const m of messages) {
    // fromMe: o senderName seria o da própria barbearia, não do cliente.
    if (m && (m.fromMe === true || m.IsFromMe === true)) continue;
    candidates.push(...pick(m, MESSAGE_NAME_KEYS));
  }
  for (const c of chats) candidates.push(...pick(c, CHAT_NAME_KEYS));
  candidates.push(...pick(root, ["senderName", "pushName"]));

  for (const c of candidates) {
    const clean = sanitizeWhatsAppContactName(c);
    if (clean) return clean;
  }
  return null;
}

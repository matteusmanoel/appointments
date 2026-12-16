/**
 * Único lugar do contato de suporte e vendas da NavalhIA e dos dados do fornecedor.
 *
 * O botão de WhatsApp, o checkout, o login, o onboarding, a Ajuda, o rodapé,
 * as páginas legais e os e-mails transacionais leem daqui. O padrão vale sem
 * variável de ambiente.
 *
 * 5545988432998 também é o telefone da barbearia de laboratório (seed / Evolution).
 * Esse uso fica nos scripts de seed e de teste. Não aponte esses arquivos para cá.
 */

export const SUPPORT_WHATSAPP_E164 = "5545988432998";
export const SUPPORT_WHATSAPP_DISPLAY = "(45) 98843-2998";
export const SUPPORT_HOURS_LABEL = "segunda a sexta, das 7h às 20h (horário de Brasília)";
/** Contato público. Também é o remetente e o reply-to quando FROM_EMAIL não vem no ambiente. */
export const SUPPORT_EMAIL = "contato@navalhia.com";

export const SUPPLIER_LEGAL_NAME = "MATEUS MANOEL FERREIRA 07784213921";
export const SUPPLIER_LEGAL_FORM = "empresário individual";
export const SUPPLIER_SIZE = "ME";
export const SUPPLIER_CNPJ = "43.317.136/0001-32";
export const SUPPLIER_ADDRESS =
  "Av. Engenheiro Hildemar Leite Franca, 493, Casa 493, Itaipu A, Foz do Iguaçu/PR, CEP 85.860-320";
/** O encarregado é o próprio titular. Não há DPO separado. */
export const SUPPLIER_ENCARREGADO = "Mateus Manoel Ferreira";

export const LEGAL_EFFECTIVE_DATE_LABEL = "16 de dezembro de 2026";

export const TERMS_PATH = "/termos";
export const PRIVACY_PATH = "/privacidade";
export const CANCELLATION_PATH = "/cancelamento";

export const SALES_WHATSAPP_MESSAGE =
  "Olá! Gostaria de saber mais sobre o NavalhIA para meu estabelecimento.";
export const SUPPORT_WHATSAPP_MESSAGE =
  "Olá, vim pelo site da NavalhIA e gostaria de tirar dúvidas.";

/** Vazio e o placeholder de exemplo caem no número deste arquivo. */
const RETIRED_OR_PLACEHOLDER = new Set(["", "5511999999999"]);

export function resolveSalesWhatsAppNumber(raw: string | undefined | null): string {
  const digits = (raw ?? "").replace(/\D/g, "");
  if (RETIRED_OR_PLACEHOLDER.has(digits)) return SUPPORT_WHATSAPP_E164;
  return digits;
}

export function whatsAppChatUrl(number: string, message?: string): string {
  const digits = number.replace(/\D/g, "");
  if (!message) return `https://wa.me/${digits}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export function supportWhatsAppUrl(message: string = SUPPORT_WHATSAPP_MESSAGE): string {
  return whatsAppChatUrl(SUPPORT_WHATSAPP_E164, message);
}

/** Linha única para o texto puro dos e-mails transacionais. */
export function supportContactPlain(): string {
  return `Suporte: WhatsApp ${SUPPORT_WHATSAPP_DISPLAY}, ${SUPPORT_HOURS_LABEL}. ${supportWhatsAppUrl()}\nE-mail: ${SUPPORT_EMAIL}`;
}

/** Remetente dos e-mails transacionais. FROM_EMAIL vazio usa o contato público. */
export function resolveFromEmail(raw: string | undefined | null): string {
  const configured = (raw ?? "").trim();
  return configured || SUPPORT_EMAIL;
}

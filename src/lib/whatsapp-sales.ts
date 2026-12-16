import {
  resolveSalesWhatsAppNumber,
  SALES_WHATSAPP_MESSAGE,
  SUPPORT_WHATSAPP_MESSAGE,
  supportWhatsAppUrl,
  whatsAppChatUrl,
} from "@/lib/support-contact";

/**
 * O número vem de `support-contact` (5545988432998).
 * `VITE_SALES_WHATSAPP_NUMBER` só substitui se for outro número de verdade:
 * vazio, 5511999999999 e o suporte antigo 5545988230845 usam o padrão do código,
 * então o botão aparece sem configuração extra.
 */
export function getWhatsAppSalesUrl(): string {
  const number = resolveSalesWhatsAppNumber(import.meta.env.VITE_SALES_WHATSAPP_NUMBER);
  const message = import.meta.env.VITE_SALES_WHATSAPP_MESSAGE || SALES_WHATSAPP_MESSAGE;
  return whatsAppChatUrl(number, message);
}

/** URL para abrir o chat de suporte, com mensagem pré-definida. */
export function getWhatsAppSupportUrl(): string {
  return supportWhatsAppUrl(SUPPORT_WHATSAPP_MESSAGE);
}

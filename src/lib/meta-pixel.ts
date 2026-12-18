/**
 * API tipada do Meta Pixel da NavalhIA (pixel 1732309718312745 em produção).
 *
 * Camada fina sobre `src/lib/tracking.ts`, que continua sendo a única implementação:
 *  - o pixel só carrega com consentimento de marketing (banner LGPD) e ID configurado;
 *  - eventos só saem nas páginas de marketing e nunca levam tokens da URL;
 *  - Purchase é deduplicado por session_id e usa eventID derivado (hash) do session_id.
 *
 * Sem consentimento ou sem ID, todas as funções são no-op e devolvem `false`.
 */

import type { BillingPlan } from "@/lib/api";
import { BILLING_PLANS } from "@/lib/billing-plans";
import {
  DEFAULT_META_PIXEL_ID,
  canTrack,
  getTrackingConfig,
  loadPixelsIfAllowed,
  preparePixelLocation,
  trackInitiateCheckout as trackingInitiateCheckout,
  trackPageView as trackingPageView,
  trackPurchase as trackingPurchase,
} from "@/lib/tracking";

export { DEFAULT_META_PIXEL_ID };

export type MetaCurrency = "BRL";

export type MetaViewContentParams = {
  content_name: string;
  content_category?: string;
  value?: number;
  currency?: MetaCurrency;
};

export type MetaInitiateCheckoutParams = {
  content_name: string;
  value: number;
  currency?: MetaCurrency;
};

export type MetaPurchaseParams = {
  content_name: string;
  value: number;
  currency?: MetaCurrency;
  /** session_id do Stripe: chave de dedupe (o eventID enviado é o hash dele). */
  eventID: string;
};

type Fbq = (...args: unknown[]) => void;

const PLAN_IDS: readonly BillingPlan[] = ["essential", "pro", "premium"];

/** Aceita id ("pro"), rótulo ("Profissional") ou preço ("297" / "R$ 297"). */
export function planFromContentName(name: string, value?: number): BillingPlan | undefined {
  const n = name.trim().toLowerCase();
  if ((PLAN_IDS as readonly string[]).includes(n)) return n as BillingPlan;
  const digits = n.replace(/[^\d]/g, "");
  const byLabel = BILLING_PLANS.find(
    (p) => p.label.toLowerCase() === n || (digits !== "" && String(p.priceValue) === digits),
  );
  if (byLabel) return byLabel.id;
  return typeof value === "number" ? BILLING_PLANS.find((p) => p.priceValue === value)?.id : undefined;
}

function fbqLoaded(): boolean {
  return typeof window !== "undefined" && typeof (window as Window & { fbq?: Fbq }).fbq === "function";
}

/** ID efetivo do pixel (env VITE_META_PIXEL_ID ou o padrão de produção). Vazio = pixel desligado. */
export function getMetaPixelId(): string {
  return getTrackingConfig().metaPixelId;
}

/** Inicializa o pixel uma vez (se permitido) e dispara PageView, com dedupe de 1 s para o mesmo caminho. */
export function trackPageView(path?: string): boolean {
  if (typeof window === "undefined" || !canTrack()) return false;
  trackingPageView(path);
  return fbqLoaded();
}

/** ViewContent ao ver planos/preços ou a landing. */
export function trackViewContent(params: MetaViewContentParams): boolean {
  if (typeof window === "undefined" || !canTrack()) return false;
  if (!preparePixelLocation("page")) return false;
  loadPixelsIfAllowed();
  const fbq = (window as Window & { fbq?: Fbq }).fbq;
  if (typeof fbq !== "function") return false;
  fbq("track", "ViewContent", {
    content_name: params.content_name,
    ...(params.content_category ? { content_category: params.content_category } : {}),
    ...(typeof params.value === "number" ? { value: params.value } : {}),
    content_type: "product",
    currency: params.currency ?? "BRL",
  });
  return true;
}

/** InitiateCheckout ao clicar em assinar / abrir o checkout (valor 147 / 297 / 449). */
export function trackInitiateCheckout(params: MetaInitiateCheckoutParams): boolean {
  if (typeof window === "undefined" || !canTrack()) return false;
  const plan = planFromContentName(params.content_name, params.value);
  if (plan) {
    // Também guarda a oferta para o valor do Purchase no retorno do Stripe.
    trackingInitiateCheckout(plan);
    return fbqLoaded();
  }
  if (!preparePixelLocation("conversion")) return false;
  loadPixelsIfAllowed();
  const fbq = (window as Window & { fbq?: Fbq }).fbq;
  if (typeof fbq !== "function") return false;
  fbq("track", "InitiateCheckout", {
    content_name: params.content_name,
    value: params.value,
    currency: params.currency ?? "BRL",
  });
  return true;
}

/**
 * Purchase na confirmação pós-checkout. `eventID` é o session_id do Stripe:
 * a dedupe por session_id (reload não conta duas vezes) e o eventID em hash ficam no tracking.
 */
export function trackPurchase(params: MetaPurchaseParams): boolean {
  const plan = planFromContentName(params.content_name);
  return trackingPurchase({
    sessionId: params.eventID,
    ...(plan ? { plan } : {}),
    value: params.value,
  });
}

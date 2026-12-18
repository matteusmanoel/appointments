/**
 * Captura e leitura de UTMs / click ids (utm_*, fbclid, gclid) da landing até o checkout.
 *
 * Reaproveita o armazenamento de `src/lib/tracking.ts` (first/last touch em localStorage,
 * valores sanitizados). Como a Política de Privacidade publicada promete, a atribuição só é
 * gravada e só vai ao checkout com consentimento de marketing (banner LGPD).
 */

import {
  ATTRIBUTION_PARAM_KEYS,
  captureAttributionFromSearch,
  getCheckoutTrackingFields,
  getStoredAttribution,
  parseAttributionParams,
  type AttributionParamKey,
  type AttributionTouch,
} from "@/lib/tracking";

export { ATTRIBUTION_PARAM_KEYS };
export type UtmKey = AttributionParamKey;
export type UtmParams = AttributionTouch;

/** Lê os parâmetros de atribuição de uma query string, já sanitizados. */
export function readUtmFromSearch(search: string | URLSearchParams): UtmParams {
  return parseAttributionParams(search);
}

/** Captura os parâmetros da URL atual (ou da informada). */
export function captureUtm(search?: string): UtmParams {
  const source = search ?? (typeof window !== "undefined" ? window.location.search : "");
  captureAttributionFromSearch(source);
  return readUtmFromSearch(source);
}

/** Último toque guardado (não expirado). Vazio sem consentimento ou sem atribuição. */
export function getLastTouchUtm(): UtmParams {
  return { ...(getStoredAttribution()?.last ?? {}) };
}

/** Primeiro toque guardado (não expirado). */
export function getFirstTouchUtm(): UtmParams {
  return { ...(getStoredAttribution()?.first ?? {}) };
}

/**
 * Campos de atribuição para o body do checkout:
 *  - `attribution`: formato já usado pelo backend (last touch + first_* );
 *  - `utm`: mesmo conteúdo, nome pedido pela integração de atribuição.
 * Vazio (ou só com o registro de consentimento) quando não há aceite.
 */
export function getUtmForCheckout(): {
  attribution?: Record<string, string>;
  utm?: Record<string, string>;
  marketing_consent?: boolean;
  marketing_consent_notice_version?: string;
  marketing_consent_at?: string;
} {
  const fields = getCheckoutTrackingFields();
  return fields.attribution ? { ...fields, utm: { ...fields.attribution } } : fields;
}

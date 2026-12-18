/**
 * Identidade visual da NavalhIA para o checkout.
 *
 * O Stripe Embedded Checkout (@stripe/stripe-js 8.x) NÃO aceita `appearance` no cliente:
 * `StripeEmbeddedCheckoutOptions` só tem clientSecret/fetchClientSecret/onComplete/etc.
 * O tema vem do Dashboard (Settings > Branding) ou de `branding_settings` na Checkout Session
 * (servidor, API mais nova). Por isso o app só estiliza a moldura ao redor do iframe.
 */
export const NAVALHIA_BRAND = {
  primary: "#6D28D9",
  accent: "#8B5CF6",
  background: "#0A0A0F",
  surface: "#14141C",
  text: "#F5F5FA",
  mutedText: "#A1A1B5",
  border: "#2A2A3A",
  danger: "#EF4444",
} as const;

/** True: o SDK instalado aceita `appearance` no Embedded Checkout. Hoje é false. */
export const EMBEDDED_CHECKOUT_SUPPORTS_APPEARANCE = false;

/**
 * Valores para `branding_settings` da Checkout Session (uso futuro no backend,
 * exige versão do stripe-node/API que o exponha) e para o Dashboard Branding.
 */
export const STRIPE_BRANDING_SETTINGS = {
  background_color: NAVALHIA_BRAND.background,
  button_color: NAVALHIA_BRAND.primary,
  display_name: "NavalhIA",
  border_style: "rounded",
} as const;

/** Converte "#RRGGBB" em "r g b" (útil para variáveis CSS). Retorna null se inválido. */
export function hexToRgbTriplet(hex: string): string | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
}

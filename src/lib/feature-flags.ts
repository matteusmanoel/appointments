/**
 * Feature flags de produto. Centraliza o que está "em desenvolvimento" e fica oculto por padrão,
 * para a UI do operador só mostrar o que está pronto. Ligue com VITE_SHOW_DEV_FEATURES=true.
 */
export const showInDevelopmentFeatures =
  import.meta.env.VITE_SHOW_DEV_FEATURES === "true";

/** Rotas ocultas da navegação principal enquanto em desenvolvimento. */
export const DEV_HIDDEN_ROUTES = ["/app/whatsapp-interno", "/app/planos"] as const;

/** Tabs da página Integrações ocultas enquanto em desenvolvimento. */
export const DEV_HIDDEN_INTEGRATION_TABS = ["brain", "preview", "api-keys"] as const;

/** True quando a rota está oculta no build atual. */
export function isRouteHidden(href: string): boolean {
  if (showInDevelopmentFeatures) return false;
  return (DEV_HIDDEN_ROUTES as readonly string[]).includes(href);
}

/** True quando a tab de Integrações está oculta no build atual. */
export function isIntegrationTabHidden(tabId: string): boolean {
  if (showInDevelopmentFeatures) return false;
  return (DEV_HIDDEN_INTEGRATION_TABS as readonly string[]).includes(tabId);
}

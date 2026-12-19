import { Navigate, useLocation } from "react-router-dom";

/**
 * Rota legada `/app/integracoes`. A tela agora vive em Configurações (`?secao=whatsapp`).
 * Preserva `step` e `openDiagnostic`.
 */
export function buildIntegrationsRedirect(search: string): string {
  const incoming = new URLSearchParams(search);
  const next = new URLSearchParams();
  next.set("secao", "whatsapp");
  const step = incoming.get("step");
  if (step) next.set("step", step);
  if (incoming.get("openDiagnostic")) next.set("openDiagnostic", incoming.get("openDiagnostic")!);
  return `/app/configuracoes?${next.toString()}`;
}

export default function Integracoes() {
  const { search } = useLocation();
  return <Navigate to={buildIntegrationsRedirect(search)} replace />;
}

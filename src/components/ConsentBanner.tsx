import { useEffect, useId, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  CONSENT_OPEN_EVENT,
  PRIVACY_POLICY_PATH,
  captureAttributionFromSearch,
  getConsentChoice,
  hasPixelIds,
  setConsent,
  trackPageView,
} from "@/lib/tracking";

/** Aparência única para os dois botões: Aceitar e Recusar têm o mesmo peso visual (escolha livre, sem indução). */
const CHOICE_BUTTON_CLASS =
  "min-h-10 rounded-xl border border-border bg-secondary px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-secondary/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

/**
 * Banner mínimo e acessível de consentimento (LGPD) para pixels de marketing.
 * Abre sozinho só quando há ID de pixel no build e o visitante ainda não escolheu.
 * Pelo link «Cookies» do rodapé abre SEMPRE: com pixels, para mudar a escolha;
 * sem pixels no build, mostra que nenhum cookie de marketing é usado (o clique nunca fica sem resposta).
 * Se o texto abaixo mudar, mude também CONSENT_NOTICE_VERSION em `tracking.ts`.
 */
export function ConsentBanner() {
  const titleId = useId();
  const descId = useId();
  const [open, setOpen] = useState(false);
  const [available, setAvailable] = useState(false);
  const [details, setDetails] = useState(false);
  const { pathname } = useLocation();
  const inApp = pathname === "/app" || pathname.startsWith("/app/");

  useEffect(() => {
    setAvailable(hasPixelIds());
    // Abre sozinho só em rotas públicas (onde rodam os pixels); em /app/* só a pedido do usuário.
    setOpen(!inApp && hasPixelIds() && getConsentChoice() === null);
    const onOpen = () => {
      setAvailable(hasPixelIds());
      setOpen(true);
    };
    window.addEventListener(CONSENT_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(CONSENT_OPEN_EVENT, onOpen);
  }, [inApp]);

  if (!open) return null;

  // Dentro do app, fica acima da barra inferior do celular.
  const positionCls = inApp
    ? "bottom-[calc(var(--mobile-bottom-nav-h)+env(safe-area-inset-bottom))] md:bottom-0"
    : "bottom-0";
  const wrapperCls = `fixed inset-x-0 ${positionCls} z-[80] p-3 pb-3 md:right-auto md:max-w-md md:p-4 md:pb-[max(1rem,env(safe-area-inset-bottom))] pointer-events-none`;

  if (!available) {
    return (
      <div
        role="dialog"
        aria-modal="false"
        aria-labelledby={titleId}
        aria-describedby={descId}
        className={wrapperCls}
      >
        <div className="pointer-events-auto rounded-2xl border border-border/70 bg-card/95 p-4 text-left text-card-foreground shadow-lg backdrop-blur-md">
          <h2 id={titleId} className="text-sm font-semibold text-foreground">
            Preferências de cookies
          </h2>
          <p id={descId} className="mt-2 text-sm text-muted-foreground leading-relaxed">
            No momento não usamos cookies nem identificadores de marketing (Meta ou TikTok) neste site. Usamos apenas o
            armazenamento essencial para o funcionamento, como manter você conectado e lembrar suas preferências.
            Detalhes na{" "}
            <Link to={PRIVACY_POLICY_PATH} className="underline underline-offset-4 hover:text-foreground">
              Política de Privacidade
            </Link>
            .
          </p>
          <div className="mt-4 flex justify-end">
            <button type="button" onClick={() => setOpen(false)} className={CHOICE_BUTTON_CLASS}>
              Entendi
            </button>
          </div>
        </div>
      </div>
    );
  }

  const choose = (choice: "granted" | "denied") => {
    const { reloadRecommended } = setConsent(choice);
    setOpen(false);
    if (choice === "granted") {
      captureAttributionFromSearch(window.location.search);
      trackPageView(window.location.pathname);
    } else if (reloadRecommended) {
      // Só recarregar descarrega por completo os scripts da Meta e do TikTok já carregados.
      window.location.reload();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      aria-describedby={descId}
      className={wrapperCls}
    >
      <div className="pointer-events-auto rounded-2xl border border-border/70 bg-card/95 p-4 text-left text-card-foreground shadow-lg backdrop-blur-md">
        <h2 id={titleId} className="text-sm font-semibold text-foreground">
          Cookies e dados de marketing
        </h2>
        <p className={`mt-1 text-xs leading-snug text-muted-foreground md:hidden ${details ? "hidden" : ""}`}>
          Usamos cookies da Meta e do TikTok para medir anúncios, só se você aceitar.{" "}
          <button type="button" onClick={() => setDetails(true)} className="underline underline-offset-4 hover:text-foreground">
            Detalhes
          </button>
        </p>
        <p
          id={descId}
          className={`mt-2 max-h-[40dvh] overflow-y-auto text-sm text-muted-foreground leading-relaxed md:block ${details ? "block" : "hidden"}`}
        >
          Se você aceitar, usamos cookies e identificadores da Meta e do TikTok para medir anúncios (visitas, início
          de checkout e compra). Também guardamos neste navegador, por até 90 dias, a origem do seu acesso (UTM e
          identificadores de clique) e a enviamos ao Stripe, nosso processador de pagamentos, junto com o checkout.
          Esses destinatários ficam fora do Brasil (transferência internacional de dados). Se você recusar, nenhum
          script é carregado e nada disso é coletado ou enviado. Você pode mudar a escolha a qualquer momento no
          link Cookies do rodapé. Detalhes na{" "}
          <Link to={PRIVACY_POLICY_PATH} className="underline underline-offset-4 hover:text-foreground">
            Política de Privacidade
          </Link>
          .
        </p>
        <div className="mt-2 grid grid-cols-2 gap-2 md:mt-4 md:flex md:flex-wrap md:items-center md:justify-end">
          <button type="button" onClick={() => choose("denied")} className={CHOICE_BUTTON_CLASS}>
            Recusar
          </button>
          <button type="button" onClick={() => choose("granted")} className={CHOICE_BUTTON_CLASS}>
            Aceitar
          </button>
        </div>
      </div>
    </div>
  );
}

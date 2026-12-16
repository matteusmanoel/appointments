import { Link } from "react-router-dom";
import { SupportContactLink } from "@/components/SupportContact";
import {
  CANCELLATION_PATH,
  PRIVACY_PATH,
  SUPPORT_EMAIL,
  SUPPORT_HOURS_LABEL,
  SUPPLIER_ADDRESS,
  SUPPLIER_CNPJ,
  SUPPLIER_LEGAL_FORM,
  SUPPLIER_LEGAL_NAME,
  SUPPLIER_SIZE,
  TERMS_PATH,
} from "@/lib/support-contact";
import { openConsentPreferences } from "@/lib/tracking";
import { cn } from "@/lib/utils";

const linkClass = "underline underline-offset-4 transition-colors hover:text-white/80";

/** Rodapé com políticas, suporte e a identificação do fornecedor (Decreto 7.962/2013). */
export function SiteFooter({ className }: { className?: string }) {
  return (
    <footer
      data-testid="site-footer"
      className={cn("border-t border-white/8 px-4 py-6 pb-24 text-center text-xs text-white/50 md:pb-6", className)}
    >
      <nav aria-label="Informações legais" className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
        <button
          type="button"
          onClick={openConsentPreferences}
          className={linkClass}
        >
          Cookies
        </button>
        <span aria-hidden="true">·</span>
        <Link to={TERMS_PATH} className={linkClass}>
          Termos de Uso
        </Link>
        <span aria-hidden="true">·</span>
        <Link to={PRIVACY_PATH} className={linkClass}>
          Política de Privacidade
        </Link>
        <span aria-hidden="true">·</span>
        <Link to={CANCELLATION_PATH} className={linkClass}>
          Cancelamento e reembolso
        </Link>
      </nav>
      <p className="mx-auto mt-3 max-w-xl leading-relaxed">
        Suporte: <SupportContactLink className="hover:text-white/80" />, {SUPPORT_HOURS_LABEL}.
      </p>
      <address className="mx-auto mt-3 max-w-xl not-italic leading-relaxed">
        <span className="block">{SUPPLIER_LEGAL_NAME}</span>
        <span className="block">
          {SUPPLIER_LEGAL_FORM}, porte {SUPPLIER_SIZE} · CNPJ {SUPPLIER_CNPJ}
        </span>
        <span className="block">
          {SUPPLIER_ADDRESS.replace(", CEP 85.860-320", "")}
          {", "}
          <span className="whitespace-nowrap">CEP 85.860-320</span>
        </span>
        <a href={`mailto:${SUPPORT_EMAIL}`} className={linkClass}>
          {SUPPORT_EMAIL}
        </a>
      </address>
    </footer>
  );
}

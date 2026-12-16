import { Link } from "react-router-dom";
import type { ReactNode } from "react";
import { SiteFooter } from "@/components/SiteFooter";
import {
  CANCELLATION_PATH,
  LEGAL_EFFECTIVE_DATE_LABEL,
  PRIVACY_PATH,
  TERMS_PATH,
} from "@/lib/support-contact";

const PAGES = [
  { href: TERMS_PATH, label: "Termos de Uso" },
  { href: PRIVACY_PATH, label: "Política de Privacidade" },
  { href: CANCELLATION_PATH, label: "Cancelamento e reembolso" },
] as const;

export function LegalDocument({ title, path, children }: { title: string; path: string; children: ReactNode }) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <main className="mx-auto max-w-3xl px-4 py-10 leading-relaxed">
        <p className="text-sm">
          <Link to="/" className="underline underline-offset-4">
            ← Voltar ao início
          </Link>
        </p>
        <nav aria-label="Documentos legais" className="mt-4 flex flex-wrap gap-x-3 gap-y-1 text-sm">
          {PAGES.map((page) =>
            page.href === path ? (
              <span key={page.href} aria-current="page" className="text-foreground">
                {page.label}
              </span>
            ) : (
              <Link key={page.href} to={page.href} className="text-muted-foreground underline underline-offset-4">
                {page.label}
              </Link>
            ),
          )}
        </nav>
        <h1 className="mt-4 text-3xl font-bold">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">Vigência: {LEGAL_EFFECTIVE_DATE_LABEL}.</p>
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}

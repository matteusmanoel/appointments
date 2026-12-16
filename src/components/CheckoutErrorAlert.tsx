import { CHECKOUT_FALLBACK_ERROR } from "@/lib/checkout-validation";
import { SUPPORT_WHATSAPP_DISPLAY } from "@/lib/support-contact";
import { getWhatsAppSupportUrl } from "@/lib/whatsapp-sales";
import { cn } from "@/lib/utils";

/** Erro do checkout. Na mensagem padrão, o número de suporte vira link para o WhatsApp. */
export function CheckoutErrorAlert({ message, className }: { message: string; className?: string }) {
  const label = SUPPORT_WHATSAPP_DISPLAY;
  const index = message === CHECKOUT_FALLBACK_ERROR ? message.indexOf(label) : -1;
  return (
    <p className={cn("text-sm text-red-400", className)} role="alert" data-testid="checkout-error">
      {index < 0 ? (
        message
      ) : (
        <>
          {message.slice(0, index)}
          <a
            href={getWhatsAppSupportUrl()}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold underline underline-offset-2"
          >
            {label}
          </a>
          {message.slice(index + label.length)}
        </>
      )}
    </p>
  );
}

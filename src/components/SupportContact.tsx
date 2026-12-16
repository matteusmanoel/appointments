import { SUPPORT_HOURS_LABEL, SUPPORT_WHATSAPP_DISPLAY } from "@/lib/support-contact";
import { getWhatsAppSupportUrl } from "@/lib/whatsapp-sales";
import { cn } from "@/lib/utils";

export function SupportContactLink({ className }: { className?: string }) {
  return (
    <a
      href={getWhatsAppSupportUrl()}
      target="_blank"
      rel="noopener noreferrer"
      className={cn("underline underline-offset-4", className)}
    >
      WhatsApp {SUPPORT_WHATSAPP_DISPLAY}
    </a>
  );
}

export function SupportContactLine({ className }: { className?: string }) {
  return (
    <p className={className}>
      Suporte: <SupportContactLink />, {SUPPORT_HOURS_LABEL}.
    </p>
  );
}

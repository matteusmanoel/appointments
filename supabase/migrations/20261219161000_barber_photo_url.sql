-- Fotos de barbeiros (sincronizadas do WhatsApp ou enviadas pelo painel). Idempotente.
-- Mesmo contrato de clients.photo_url: URL estável servida pelo backend (/api/public/client-photos/...)
-- quando copiada para o S3, ou URL do provider quando o S3 não está disponível.

ALTER TABLE public.barbers
  ADD COLUMN IF NOT EXISTS photo_url text;

-- Aproveita fotos já gravadas na coluna legada avatar_url.
UPDATE public.barbers
   SET photo_url = avatar_url
 WHERE photo_url IS NULL
   AND avatar_url IS NOT NULL
   AND btrim(avatar_url) <> '';

COMMENT ON COLUMN public.barbers.photo_url IS 'Barber profile photo URL (WhatsApp sync or uploaded by the shop).';

-- Desempenho de Reativação / Fila de Espera (Inteligência):
-- dedupe da reativação é checado por barbearia + chave, em qualquer status (o índice único existente só cobre 'queued').
CREATE INDEX IF NOT EXISTS idx_scheduled_messages_shop_dedupe_all
  ON public.scheduled_messages (barbershop_id, dedupe_key)
  WHERE dedupe_key IS NOT NULL;

-- Comparação por telefone só com dígitos (clientes x fila / conversas), com e sem DDI 55.
CREATE INDEX IF NOT EXISTS idx_clients_shop_phone_digits
  ON public.clients (barbershop_id, (regexp_replace(phone, '[^0-9]', '', 'g')));

CREATE INDEX IF NOT EXISTS idx_waitlist_shop_phone_digits
  ON public.appointment_waitlist (barbershop_id, (regexp_replace(client_phone, '[^0-9]', '', 'g')));

CREATE INDEX IF NOT EXISTS idx_ai_conversations_shop_thread
  ON public.ai_conversations (barbershop_id, external_thread_id);

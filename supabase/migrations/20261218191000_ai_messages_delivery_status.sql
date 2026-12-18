-- Status de entrega das mensagens da IA (check / double-check na UI) e deduplicação
-- por provider_message_id dentro da conversa.
-- Espelha o DDL de backend/src/db/ensure-schema.ts, que não roda nos handlers Lambda.
-- Idempotente (ADD COLUMN / CREATE ... IF NOT EXISTS). Já aplicada em produção em 18/12/2026.

-- Message delivery (UI check / double-check).
ALTER TABLE public.ai_messages ADD COLUMN IF NOT EXISTS delivery_status text;
ALTER TABLE public.ai_messages ADD COLUMN IF NOT EXISTS delivered_at timestamptz;

-- Prevent duplicate messages per conversation when syncing from provider (e.g. provider_message_id).
CREATE UNIQUE INDEX IF NOT EXISTS ai_messages_conversation_provider_message_id_key
  ON public.ai_messages (conversation_id, provider_message_id) WHERE provider_message_id IS NOT NULL;

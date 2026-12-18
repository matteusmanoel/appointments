-- Intervalo entre horários sugeridos pelo assistente. Idempotente: produção
-- chegou a responder 42703 porque a coluna ainda não existia.
ALTER TABLE public.barbershop_ai_settings
  ADD COLUMN IF NOT EXISTS booking_buffer_minutes integer NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'barbershop_ai_settings_booking_buffer_minutes_check'
  ) THEN
    ALTER TABLE public.barbershop_ai_settings
      ADD CONSTRAINT barbershop_ai_settings_booking_buffer_minutes_check
      CHECK (booking_buffer_minutes >= 0 AND booking_buffer_minutes <= 30);
  END IF;
END $$;

COMMENT ON COLUMN public.barbershop_ai_settings.booking_buffer_minutes IS
  'Minutos de intervalo entre agendamentos sugeridos pelo assistente (0–30).';

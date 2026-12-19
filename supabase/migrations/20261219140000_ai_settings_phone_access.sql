-- Allowlist / blocklist de números para a IA do WhatsApp. Idempotente.
-- phone_access_mode: 'all' (padrão, IA atende todos), 'allowlist' (só allowed_phones),
-- 'blocklist' (todos, exceto blocked_phones). Números guardados só com dígitos (DDI 55).
ALTER TABLE public.barbershop_ai_settings
  ADD COLUMN IF NOT EXISTS phone_access_mode TEXT NOT NULL DEFAULT 'all',
  ADD COLUMN IF NOT EXISTS allowed_phones TEXT[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS blocked_phones TEXT[] NOT NULL DEFAULT '{}'::text[];

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'barbershop_ai_settings_phone_access_mode_check'
  ) THEN
    ALTER TABLE public.barbershop_ai_settings
      ADD CONSTRAINT barbershop_ai_settings_phone_access_mode_check
      CHECK (phone_access_mode IN ('all', 'allowlist', 'blocklist'));
  END IF;
END $$;

COMMENT ON COLUMN public.barbershop_ai_settings.phone_access_mode IS
  'Controle de acesso da IA por número: all | allowlist | blocklist.';
COMMENT ON COLUMN public.barbershop_ai_settings.allowed_phones IS
  'Números (dígitos com DDI) que a IA pode atender quando phone_access_mode = allowlist.';
COMMENT ON COLUMN public.barbershop_ai_settings.blocked_phones IS
  'Números (dígitos com DDI) que a IA não atende quando phone_access_mode = blocklist.';

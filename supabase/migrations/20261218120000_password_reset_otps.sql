-- OTP de recuperação de acesso por WhatsApp (principal) e e-mail (secundário).
-- Código de 6 dígitos, expiração curta (10 min), hash seguro (sha-256 + segredo do servidor),
-- limite de tentativas. Idempotente (CREATE ... IF NOT EXISTS).

CREATE TABLE IF NOT EXISTS public.password_reset_otps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('whatsapp', 'email')),
  code_hash text NOT NULL,
  -- Mascarado para feedback na UI (ex.: "+55 ••• ••98" / "a***@gmail.com"). Sem dado sensível em claro.
  destination_mask text,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Lookup do OTP ativo mais recente por conta.
CREATE INDEX IF NOT EXISTS idx_password_reset_otps_profile
  ON public.password_reset_otps (profile_id, created_at DESC);

-- Varredura de expirados (limpeza) e verificação por validade.
CREATE INDEX IF NOT EXISTS idx_password_reset_otps_expires
  ON public.password_reset_otps (expires_at);

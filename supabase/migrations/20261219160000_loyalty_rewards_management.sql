-- Gestão de Prêmios de Fidelidade e Atribuição Manual/Automática a Clientes. Idempotente.

-- 1) Catálogo de prêmios da barbearia
CREATE TABLE IF NOT EXISTS public.loyalty_rewards (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  barbershop_id UUID NOT NULL REFERENCES public.barbershops(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  points_required INTEGER,
  reward_type TEXT NOT NULL DEFAULT 'custom',
  discount_value NUMERIC(10, 2),
  service_id UUID REFERENCES public.services(id) ON DELETE SET NULL,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'loyalty_rewards_points_required_check'
  ) THEN
    ALTER TABLE public.loyalty_rewards
      ADD CONSTRAINT loyalty_rewards_points_required_check
      CHECK (points_required IS NULL OR points_required >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'loyalty_rewards_reward_type_check'
  ) THEN
    ALTER TABLE public.loyalty_rewards
      ADD CONSTRAINT loyalty_rewards_reward_type_check
      CHECK (reward_type IN ('service_free', 'discount_percent', 'discount_fixed', 'custom'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'loyalty_rewards_discount_value_check'
  ) THEN
    ALTER TABLE public.loyalty_rewards
      ADD CONSTRAINT loyalty_rewards_discount_value_check
      CHECK (discount_value IS NULL OR discount_value >= 0);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_loyalty_rewards_barbershop
  ON public.loyalty_rewards(barbershop_id);
CREATE INDEX IF NOT EXISTS idx_loyalty_rewards_barbershop_active
  ON public.loyalty_rewards(barbershop_id, active);

COMMENT ON TABLE public.loyalty_rewards IS
  'Catálogo de prêmios de fidelidade configurados por barbearia.';

-- 2) Prêmios atribuídos a clientes (manual ou automático)
CREATE TABLE IF NOT EXISTS public.client_loyalty_rewards (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  barbershop_id UUID NOT NULL REFERENCES public.barbershops(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  reward_id UUID REFERENCES public.loyalty_rewards(id) ON DELETE SET NULL,
  reward_name TEXT NOT NULL,
  reward_type TEXT NOT NULL DEFAULT 'custom',
  discount_value NUMERIC(10, 2),
  service_id UUID REFERENCES public.services(id) ON DELETE SET NULL,
  points_spent INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'available',
  source TEXT NOT NULL DEFAULT 'manual',
  notes TEXT,
  granted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  granted_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  redeemed_at TIMESTAMP WITH TIME ZONE,
  expires_at TIMESTAMP WITH TIME ZONE,
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'client_loyalty_rewards_reward_type_check'
  ) THEN
    ALTER TABLE public.client_loyalty_rewards
      ADD CONSTRAINT client_loyalty_rewards_reward_type_check
      CHECK (reward_type IN ('service_free', 'discount_percent', 'discount_fixed', 'custom'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'client_loyalty_rewards_discount_value_check'
  ) THEN
    ALTER TABLE public.client_loyalty_rewards
      ADD CONSTRAINT client_loyalty_rewards_discount_value_check
      CHECK (discount_value IS NULL OR discount_value >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'client_loyalty_rewards_points_spent_check'
  ) THEN
    ALTER TABLE public.client_loyalty_rewards
      ADD CONSTRAINT client_loyalty_rewards_points_spent_check
      CHECK (points_spent >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'client_loyalty_rewards_status_check'
  ) THEN
    ALTER TABLE public.client_loyalty_rewards
      ADD CONSTRAINT client_loyalty_rewards_status_check
      CHECK (status IN ('available', 'redeemed', 'expired', 'canceled'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'client_loyalty_rewards_source_check'
  ) THEN
    ALTER TABLE public.client_loyalty_rewards
      ADD CONSTRAINT client_loyalty_rewards_source_check
      CHECK (source IN ('manual', 'automatic'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_client_loyalty_rewards_barbershop
  ON public.client_loyalty_rewards(barbershop_id);
CREATE INDEX IF NOT EXISTS idx_client_loyalty_rewards_client
  ON public.client_loyalty_rewards(barbershop_id, client_id);
CREATE INDEX IF NOT EXISTS idx_client_loyalty_rewards_status
  ON public.client_loyalty_rewards(barbershop_id, status);
CREATE INDEX IF NOT EXISTS idx_client_loyalty_rewards_granted_at
  ON public.client_loyalty_rewards(barbershop_id, granted_at DESC);
CREATE INDEX IF NOT EXISTS idx_client_loyalty_rewards_expiring
  ON public.client_loyalty_rewards(barbershop_id, expires_at)
  WHERE status = 'available' AND expires_at IS NOT NULL;

COMMENT ON TABLE public.client_loyalty_rewards IS
  'Prêmios de fidelidade atribuídos a clientes (manualmente ou por pontos) e seu status de resgate.';

-- 3) RLS (idempotente)
ALTER TABLE public.loyalty_rewards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_loyalty_rewards ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'loyalty_rewards'
      AND policyname = 'Users manage loyalty rewards from their barbershop'
  ) THEN
    CREATE POLICY "Users manage loyalty rewards from their barbershop"
      ON public.loyalty_rewards FOR ALL
      USING (barbershop_id = public.get_user_barbershop_id())
      WITH CHECK (barbershop_id = public.get_user_barbershop_id());
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'client_loyalty_rewards'
      AND policyname = 'Users manage client loyalty rewards from their barbershop'
  ) THEN
    CREATE POLICY "Users manage client loyalty rewards from their barbershop"
      ON public.client_loyalty_rewards FOR ALL
      USING (barbershop_id = public.get_user_barbershop_id())
      WITH CHECK (barbershop_id = public.get_user_barbershop_id());
  END IF;
END $$;

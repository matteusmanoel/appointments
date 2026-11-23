-- Clube de assinatura, fase A: cota por serviço e uso do plano na agenda.
-- Ver docs/CLUBE_ASSINATURA_PLANO.md e docs/adr/0006-uso-do-plano-na-agenda.md.

-- 1. Itens do plano: cada serviço com a quantidade por ciclo. NULL = ilimitado.
CREATE TABLE IF NOT EXISTS public.barbershop_plan_items (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id            UUID NOT NULL REFERENCES public.barbershop_plans(id) ON DELETE CASCADE,
  service_id         UUID NOT NULL REFERENCES public.services(id) ON DELETE CASCADE,
  quantity_per_cycle INT CHECK (quantity_per_cycle IS NULL OR quantity_per_cycle > 0),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (plan_id, service_id)
);

CREATE INDEX IF NOT EXISTS barbershop_plan_items_plan_idx
  ON public.barbershop_plan_items (plan_id);

-- Backfill a partir de service_ids/max_visits. Antes, max_visits era um teto de visitas no ciclo
-- que nunca foi aplicado. Cada serviço herda max_visits como sua quantidade (NULL continua ilimitado).
-- Isso é mais generoso que um teto somado, e nada era cobrado por ele até agora: nenhum assinante perde.
-- Só serviços que ainda existem na mesma barbearia entram.
INSERT INTO public.barbershop_plan_items (plan_id, service_id, quantity_per_cycle)
SELECT p.id, s.id, p.max_visits
FROM public.barbershop_plans p
CROSS JOIN LATERAL unnest(p.service_ids) AS sid(service_id)
JOIN public.services s ON s.id = sid.service_id AND s.barbershop_id = p.barbershop_id
ON CONFLICT (plan_id, service_id) DO NOTHING;

-- service_ids e max_visits deixam de ser lidos. Remover numa migração posterior.
COMMENT ON COLUMN public.barbershop_plans.service_ids IS 'Obsoleto: use barbershop_plan_items.';
COMMENT ON COLUMN public.barbershop_plans.max_visits IS 'Obsoleto: use barbershop_plan_items.quantity_per_cycle.';

-- 2. Uso do plano em cada item do agendamento.
ALTER TABLE public.appointment_services
  ADD COLUMN IF NOT EXISTS list_price NUMERIC(10,2),
  ADD COLUMN IF NOT EXISTS covered_by_plan BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS plan_subscription_id UUID
    REFERENCES public.client_plan_subscriptions(id) ON DELETE SET NULL;

UPDATE public.appointment_services SET list_price = price WHERE list_price IS NULL;

CREATE INDEX IF NOT EXISTS appointment_services_plan_usage_idx
  ON public.appointment_services (plan_subscription_id, service_id)
  WHERE covered_by_plan;

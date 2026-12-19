import { pool } from "../db.js";

function isUndefinedTableOrColumn(e: unknown): boolean {
  const code = (e as { code?: string })?.code;
  return code === "42P01" || code === "42703";
}

/**
 * Ensures critical tables/columns exist in local/docker DBs.
 * This repo uses SQL migrations (supabase/), but docker volumes may start without them applied.
 * Keep this idempotent and conservative.
 */
export async function ensureCriticalSchema(): Promise<void> {
  for (const col of ["subscription_status_changed_at", "subscription_current_period_end", "subscription_event_at"]) {
    await pool.query(`ALTER TABLE public.barbershops ADD COLUMN IF NOT EXISTS ${col} timestamptz`).catch(() => {});
  }
  // Endurecimento de autenticação/cobrança (ver supabase/migrations/20261113120000_auth_hardening.sql).
  await pool
    .query(
      `CREATE TABLE IF NOT EXISTS public.password_reset_tokens (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
        token_hash text NOT NULL UNIQUE,
        expires_at timestamptz NOT NULL,
        used_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      )`
    )
    .catch(() => {});
  // OTP de recuperação por WhatsApp/e-mail (ver supabase/migrations/20261218120000_password_reset_otps.sql).
  await pool
    .query(
      `CREATE TABLE IF NOT EXISTS public.password_reset_otps (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
        channel text NOT NULL CHECK (channel IN ('whatsapp', 'email')),
        code_hash text NOT NULL,
        destination_mask text,
        expires_at timestamptz NOT NULL,
        consumed_at timestamptz,
        attempts integer NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL DEFAULT now()
      )`
    )
    .catch(() => {});
  await pool
    .query(
      `CREATE INDEX IF NOT EXISTS idx_password_reset_otps_profile ON public.password_reset_otps (profile_id, created_at DESC)`
    )
    .catch(() => {});
  await pool
    .query(
      `CREATE TABLE IF NOT EXISTS public.stripe_events (
        event_id text PRIMARY KEY,
        type text NOT NULL,
        received_at timestamptz NOT NULL DEFAULT now(),
        processed_at timestamptz
      )`
    )
    .catch(() => {});
  await pool
    .query(
      `CREATE TABLE IF NOT EXISTS public.checkout_session_exchanges (
        stripe_session_id text PRIMARY KEY,
        consumed_at timestamptz NOT NULL DEFAULT now()
      )`
    )
    .catch(() => {});

  await pool
    .query(
      `CREATE TABLE IF NOT EXISTS public.billing_notice_log (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        barbershop_id uuid NOT NULL REFERENCES public.barbershops(id) ON DELETE CASCADE,
        kind text NOT NULL,
        ref text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (barbershop_id, kind, ref)
      )`
    )
    .catch(() => {});

  // Conversation runtime: pause handoff + optional account-wide selected barbershop.
  await pool
    .query(
      `CREATE TABLE IF NOT EXISTS public.ai_conversation_runtime (
        conversation_id uuid PRIMARY KEY REFERENCES public.ai_conversations(id) ON DELETE CASCADE,
        paused_until timestamptz,
        paused_by text CHECK (paused_by IS NULL OR paused_by IN ('auto', 'manual', 'rule')),
        paused_reason text,
        selected_barbershop_id uuid,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )`
    )
    .catch(() => {});

  // Make sure columns exist even if table was created by older schema.
  await pool
    .query(`ALTER TABLE public.ai_conversation_runtime ADD COLUMN IF NOT EXISTS paused_until timestamptz`)
    .catch(() => {});
  await pool
    .query(
      `ALTER TABLE public.ai_conversation_runtime
       ADD COLUMN IF NOT EXISTS paused_by text`
    )
    .catch(() => {});
  await pool
    .query(
      `ALTER TABLE public.ai_conversation_runtime
       ADD COLUMN IF NOT EXISTS paused_reason text`
    )
    .catch(() => {});
  await pool
    .query(
      `ALTER TABLE public.ai_conversation_runtime
       ADD COLUMN IF NOT EXISTS selected_barbershop_id uuid`
    )
    .catch(() => {});
  await pool
    .query(
      `ALTER TABLE public.ai_conversation_runtime
       ADD COLUMN IF NOT EXISTS booking_draft jsonb`
    )
    .catch(() => {});
  await pool
    .query(
      `ALTER TABLE public.ai_conversation_runtime
       ADD COLUMN IF NOT EXISTS pending_intents jsonb`
    )
    .catch(() => {});

  await pool
    .query(
      `CREATE INDEX IF NOT EXISTS ai_conversation_runtime_paused_until_idx
       ON public.ai_conversation_runtime (paused_until) WHERE paused_until IS NOT NULL`
    )
    .catch(() => {});

  // Handoff settings + audit.
  await pool
    .query(
      `CREATE TABLE IF NOT EXISTS public.barbershop_ai_handoff_settings (
        barbershop_id uuid PRIMARY KEY REFERENCES public.barbershops(id) ON DELETE CASCADE,
        enabled boolean NOT NULL DEFAULT true,
        pause_hours int NOT NULL DEFAULT 4,
        on_user_request_enabled boolean NOT NULL DEFAULT true,
        user_request_keywords text[] NOT NULL DEFAULT ARRAY['falar com humano', 'atendente', 'pessoa', 'assistência humana']::text[],
        on_agent_failure_enabled boolean NOT NULL DEFAULT false,
        handoff_message text,
        resume_message text,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )`
    )
    .catch(() => {});

  await pool
    .query(
      `CREATE TABLE IF NOT EXISTS public.ai_handoff_events (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        barbershop_id uuid NOT NULL REFERENCES public.barbershops(id) ON DELETE CASCADE,
        conversation_id uuid NOT NULL REFERENCES public.ai_conversations(id) ON DELETE CASCADE,
        event_type text NOT NULL CHECK (event_type IN ('paused', 'resumed', 'pending_review')),
        triggered_by text NOT NULL CHECK (triggered_by IN ('auto', 'manual', 'rule', 'keyword', 'agent_failure', 'delivery_failure', 'job_failure')),
        reason text,
        created_at timestamptz NOT NULL DEFAULT now()
      )`
    )
    .catch(() => {});

  // Widen check constraints to include worker-generated event types added after initial schema.
  await pool.query(`ALTER TABLE public.ai_handoff_events DROP CONSTRAINT IF EXISTS ai_handoff_events_event_type_check`).catch(() => {});
  await pool.query(
    `ALTER TABLE public.ai_handoff_events ADD CONSTRAINT ai_handoff_events_event_type_check
     CHECK (event_type IN ('paused', 'resumed', 'pending_review'))`
  ).catch(() => {});
  await pool.query(`ALTER TABLE public.ai_handoff_events DROP CONSTRAINT IF EXISTS ai_handoff_events_triggered_by_check`).catch(() => {});
  await pool.query(
    `ALTER TABLE public.ai_handoff_events ADD CONSTRAINT ai_handoff_events_triggered_by_check
     CHECK (triggered_by IN ('auto', 'manual', 'rule', 'keyword', 'agent_failure', 'delivery_failure', 'job_failure'))`
  ).catch(() => {});

  // Track conversations that need human follow-up (populated by the AI worker on job failure/delivery failure).
  await pool.query(
    `ALTER TABLE public.ai_conversations ADD COLUMN IF NOT EXISTS needs_human_followup boolean NOT NULL DEFAULT false`
  ).catch((e) => {
    if (!isUndefinedTableOrColumn(e)) throw e;
  });

  // Message delivery (UI check / double-check).
  await pool
    .query(`ALTER TABLE public.ai_messages ADD COLUMN IF NOT EXISTS delivery_status text`)
    .catch((e) => {
      if (!isUndefinedTableOrColumn(e)) throw e;
    });
  await pool
    .query(`ALTER TABLE public.ai_messages ADD COLUMN IF NOT EXISTS delivered_at timestamptz`)
    .catch((e) => {
      if (!isUndefinedTableOrColumn(e)) throw e;
    });

  // Prevent duplicate messages per conversation when syncing from provider (e.g. provider_message_id).
  await pool
    .query(
      `CREATE UNIQUE INDEX IF NOT EXISTS ai_messages_conversation_provider_message_id_key
       ON public.ai_messages (conversation_id, provider_message_id) WHERE provider_message_id IS NOT NULL`
    )
    .catch(() => {});

  // Booking buffer (minutes between appointments) per barbershop; 0–30.
  await pool
    .query(
      `ALTER TABLE public.barbershop_ai_settings
       ADD COLUMN IF NOT EXISTS booking_buffer_minutes int NOT NULL DEFAULT 0`
    )
    .catch((e) => {
      if (!isUndefinedTableOrColumn(e)) throw e;
    });
  await pool
    .query(
      `ALTER TABLE public.barbershop_ai_settings
       DROP CONSTRAINT IF EXISTS barbershop_ai_settings_booking_buffer_minutes_check`
    )
    .catch(() => {});
  await pool
    .query(
      `ALTER TABLE public.barbershop_ai_settings
       ADD CONSTRAINT barbershop_ai_settings_booking_buffer_minutes_check
       CHECK (booking_buffer_minutes >= 0 AND booking_buffer_minutes <= 30)`
    )
    .catch(() => {});

  // Allowlist / blocklist da IA por número (ver supabase/migrations/20261219140000_ai_settings_phone_access.sql).
  await pool
    .query(
      `ALTER TABLE public.barbershop_ai_settings
       ADD COLUMN IF NOT EXISTS phone_access_mode TEXT NOT NULL DEFAULT 'all',
       ADD COLUMN IF NOT EXISTS allowed_phones TEXT[] NOT NULL DEFAULT '{}'::text[],
       ADD COLUMN IF NOT EXISTS blocked_phones TEXT[] NOT NULL DEFAULT '{}'::text[]`
    )
    .catch((e) => {
      if (!isUndefinedTableOrColumn(e)) throw e;
    });

  // Fotos de barbeiros + índices de Reativação/Fila (ver supabase/migrations/20261219161000_barber_photo_url.sql).
  await pool
    .query(`ALTER TABLE public.barbers ADD COLUMN IF NOT EXISTS photo_url text`)
    .catch((e) => {
      if (!isUndefinedTableOrColumn(e)) throw e;
    });
  await pool
    .query(
      `UPDATE public.barbers
          SET photo_url = avatar_url
        WHERE photo_url IS NULL AND avatar_url IS NOT NULL AND btrim(avatar_url) <> ''`,
    )
    .catch(() => {});
  for (const sql of [
    `CREATE INDEX IF NOT EXISTS idx_scheduled_messages_shop_dedupe_all
       ON public.scheduled_messages (barbershop_id, dedupe_key) WHERE dedupe_key IS NOT NULL`,
    `CREATE INDEX IF NOT EXISTS idx_clients_shop_phone_digits
       ON public.clients (barbershop_id, (regexp_replace(phone, '[^0-9]', '', 'g')))`,
    `CREATE INDEX IF NOT EXISTS idx_waitlist_shop_phone_digits
       ON public.appointment_waitlist (barbershop_id, (regexp_replace(client_phone, '[^0-9]', '', 'g')))`,
    `CREATE INDEX IF NOT EXISTS idx_ai_conversations_shop_thread
       ON public.ai_conversations (barbershop_id, external_thread_id)`,
  ]) {
    await pool.query(sql).catch(() => {});
  }

  // Barbershop geo (WhatsApp location pin)
  await pool
    .query(
      `ALTER TABLE public.barbershops
       ADD COLUMN IF NOT EXISTS latitude double precision,
       ADD COLUMN IF NOT EXISTS longitude double precision,
       ADD COLUMN IF NOT EXISTS pix_key text,
       ADD COLUMN IF NOT EXISTS pix_holder_name text,
       ADD COLUMN IF NOT EXISTS pix_key_type text`,
    )
    .catch((e) => {
      if (!isUndefinedTableOrColumn(e)) throw e;
    });

  await pool
    .query(
      `ALTER TABLE public.barbershop_ai_settings
       ADD COLUMN IF NOT EXISTS n8n_chat_webhook_url text`
    )
    .catch((e) => {
      if (!isUndefinedTableOrColumn(e)) throw e;
    });

  await pool
    .query(
      `ALTER TABLE public.barbershop_whatsapp_connections
       ADD COLUMN IF NOT EXISTS evolution_instance_name text`
    )
    .catch((e) => {
      if (!isUndefinedTableOrColumn(e)) throw e;
    });

  await pool
    .query(
      `CREATE TABLE IF NOT EXISTS public.agenda_activity (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        barbershop_id uuid NOT NULL REFERENCES public.barbershops(id) ON DELETE CASCADE,
        appointment_id uuid REFERENCES public.appointments(id) ON DELETE SET NULL,
        conversation_id uuid REFERENCES public.ai_conversations(id) ON DELETE SET NULL,
        type text NOT NULL,
        actor text NOT NULL,
        client_name text,
        client_phone text,
        scheduled_date date,
        scheduled_time time,
        summary text,
        created_at timestamptz NOT NULL DEFAULT now()
      )`
    )
    .catch(() => {});

  await pool
    .query(
      `CREATE INDEX IF NOT EXISTS agenda_activity_barbershop_created_idx
       ON public.agenda_activity (barbershop_id, created_at DESC)`
    )
    .catch(() => {});

  await pool
    .query(`ALTER TABLE public.appointment_waitlist ADD COLUMN IF NOT EXISTS desired_time time`)
    .catch((e) => {
      if (!isUndefinedTableOrColumn(e)) throw e;
    });

  await pool
    .query(
      `CREATE INDEX IF NOT EXISTS appointment_waitlist_clock_idx
       ON public.appointment_waitlist (barbershop_id, desired_date, desired_time, status)`,
    )
    .catch((e) => {
      if (!isUndefinedTableOrColumn(e)) throw e;
    });

  await pool
    .query(`ALTER TABLE public.agenda_activity DROP CONSTRAINT IF EXISTS agenda_activity_type_check`)
    .catch((e) => {
      if (!isUndefinedTableOrColumn(e)) throw e;
    });

  await pool
    .query(
      `ALTER TABLE public.agenda_activity ADD CONSTRAINT agenda_activity_type_check
       CHECK (type IN (
         'appointment_created',
         'rescheduled',
         'cancelled',
         'confirmed',
         'reminder_sent',
         'waitlist_offered',
         'no_show',
         'payment_recognized',
         'conversation_started',
         'send_failure',
         'agent_silenced',
         'agent_stuck',
         'tool_error_escalated',
         'payment_sent',
         'payment_failed',
         'plan_requested'
       ))`,
    )
    .catch((e) => {
      if (!isUndefinedTableOrColumn(e) && (e as { code?: string }).code !== "42710") throw e;
    });

  await pool
    .query(
      `ALTER TABLE public.clients
       ADD COLUMN IF NOT EXISTS photo_url text,
       ADD COLUMN IF NOT EXISTS whatsapp_contact_name text,
       ADD COLUMN IF NOT EXISTS name_confirmed boolean NOT NULL DEFAULT true`,
    )
    .catch((e) => {
      if (!isUndefinedTableOrColumn(e)) throw e;
    });

  await pool
    .query(
      `CREATE TABLE IF NOT EXISTS public.ai_turn_sheets (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        barbershop_id uuid NOT NULL REFERENCES public.barbershops(id) ON DELETE CASCADE,
        conversation_id uuid NOT NULL,
        job_id uuid NOT NULL UNIQUE,
        provider_event_id text,
        at timestamptz NOT NULL DEFAULT now(),
        inbound_preview text,
        reply_preview text,
        phone_mask text,
        decision_owner text,
        canonical_state text,
        conversation_state text,
        intent jsonb,
        routing jsonb,
        tools_requested jsonb NOT NULL DEFAULT '[]'::jsonb,
        tools_executed jsonb NOT NULL DEFAULT '[]'::jsonb,
        silenced_by text,
        outbound jsonb,
        created_at timestamptz NOT NULL DEFAULT now()
      )`,
    )
    .catch(() => {});
  await pool
    .query(
      `CREATE INDEX IF NOT EXISTS ai_turn_sheets_barbershop_at_idx
       ON public.ai_turn_sheets (barbershop_id, at DESC)`,
    )
    .catch(() => {});
  await pool
    .query(
      `CREATE INDEX IF NOT EXISTS ai_turn_sheets_conversation_at_idx
       ON public.ai_turn_sheets (conversation_id, at)`,
    )
    .catch(() => {});
  await pool
    .query(
      `CREATE TABLE IF NOT EXISTS public.ai_usage_alerts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        barbershop_id uuid NOT NULL REFERENCES public.barbershops(id) ON DELETE CASCADE,
        period text NOT NULL,
        threshold_pct integer NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (barbershop_id, period, threshold_pct)
      )`
    )
    .catch(() => {});

  await pool
    .query(
      `CREATE TABLE IF NOT EXISTS public.ai_hard_cap_notices (
        conversation_id uuid NOT NULL REFERENCES public.ai_conversations(id) ON DELETE CASCADE,
        period text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (conversation_id, period)
      )`
    )
    .catch(() => {});

  await pool
    .query(`ALTER TABLE public.barbershop_api_keys ADD COLUMN IF NOT EXISTS key_prefix text`)
    .catch(() => {});
  await pool
    .query(`ALTER TABLE public.barbershop_api_keys ADD COLUMN IF NOT EXISTS key_lookup_hash text`)
    .catch(() => {});
  await pool
    .query(
      `CREATE UNIQUE INDEX IF NOT EXISTS barbershop_api_keys_lookup_hash_uidx
       ON public.barbershop_api_keys (key_lookup_hash)
       WHERE key_lookup_hash IS NOT NULL`,
    )
    .catch(() => {});
  await pool
    .query(
      `CREATE UNIQUE INDEX IF NOT EXISTS barbershop_api_keys_prefix_uidx
       ON public.barbershop_api_keys (key_prefix)
       WHERE key_prefix IS NOT NULL`,
    )
    .catch(() => {});
  // Revisão de segurança do PR #30: lookup vira HMAC com pepper; os SHA-256 antigos são apagados uma
  // única vez (a coluna key_secret_bits marca a aplicação). Mesmo bloco de supabase/migrations/20261114030000_*.sql.
  await pool
    .query(
      `DO $$
       BEGIN
         IF NOT EXISTS (
           SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'barbershop_api_keys' AND column_name = 'key_secret_bits'
         ) THEN
           ALTER TABLE public.barbershop_api_keys ADD COLUMN key_secret_bits integer;
           UPDATE public.barbershop_api_keys SET key_lookup_hash = NULL WHERE key_lookup_hash IS NOT NULL;
         END IF;
       END $$`,
    )
    .catch(() => {});

  // Gestão de prêmios de fidelidade e atribuições manuais/automáticas (20261219160000_loyalty_rewards_management.sql)
  await pool
    .query(
      `CREATE TABLE IF NOT EXISTS public.loyalty_rewards (
         id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
         barbershop_id UUID NOT NULL REFERENCES public.barbershops(id) ON DELETE CASCADE,
         name TEXT NOT NULL,
         description TEXT,
         points_required INTEGER CHECK (points_required IS NULL OR points_required >= 0),
         reward_type TEXT NOT NULL DEFAULT 'custom' CHECK (reward_type IN ('service_free', 'discount_percent', 'discount_fixed', 'custom')),
         discount_value NUMERIC(10, 2) CHECK (discount_value IS NULL OR discount_value >= 0),
         service_id UUID REFERENCES public.services(id) ON DELETE SET NULL,
         active BOOLEAN NOT NULL DEFAULT true,
         created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
         updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
       )`,
    )
    .catch(() => {});
  await pool
    .query(
      `CREATE INDEX IF NOT EXISTS idx_loyalty_rewards_barbershop ON public.loyalty_rewards(barbershop_id)`,
    )
    .catch(() => {});
  await pool
    .query(
      `CREATE INDEX IF NOT EXISTS idx_loyalty_rewards_barbershop_active ON public.loyalty_rewards(barbershop_id, active)`,
    )
    .catch(() => {});
  await pool
    .query(
      `CREATE TABLE IF NOT EXISTS public.client_loyalty_rewards (
         id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
         barbershop_id UUID NOT NULL REFERENCES public.barbershops(id) ON DELETE CASCADE,
         client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
         reward_id UUID REFERENCES public.loyalty_rewards(id) ON DELETE SET NULL,
         reward_name TEXT NOT NULL,
         reward_type TEXT NOT NULL DEFAULT 'custom' CHECK (reward_type IN ('service_free', 'discount_percent', 'discount_fixed', 'custom')),
         discount_value NUMERIC(10, 2) CHECK (discount_value IS NULL OR discount_value >= 0),
         service_id UUID REFERENCES public.services(id) ON DELETE SET NULL,
         points_spent INTEGER NOT NULL DEFAULT 0 CHECK (points_spent >= 0),
         status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'redeemed', 'expired', 'canceled')),
         source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'automatic')),
         notes TEXT,
         granted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
         granted_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
         redeemed_at TIMESTAMP WITH TIME ZONE,
         expires_at TIMESTAMP WITH TIME ZONE,
         updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
       )`,
    )
    .catch(() => {});
  await pool
    .query(
      `CREATE INDEX IF NOT EXISTS idx_client_loyalty_rewards_barbershop ON public.client_loyalty_rewards(barbershop_id)`,
    )
    .catch(() => {});
  await pool
    .query(
      `CREATE INDEX IF NOT EXISTS idx_client_loyalty_rewards_client ON public.client_loyalty_rewards(barbershop_id, client_id)`,
    )
    .catch(() => {});
  await pool
    .query(
      `CREATE INDEX IF NOT EXISTS idx_client_loyalty_rewards_status ON public.client_loyalty_rewards(barbershop_id, status)`,
    )
    .catch(() => {});
  await pool
    .query(
      `CREATE INDEX IF NOT EXISTS idx_client_loyalty_rewards_granted_at ON public.client_loyalty_rewards(barbershop_id, granted_at DESC)`,
    )
    .catch(() => {});
  await pool
    .query(
      `CREATE INDEX IF NOT EXISTS idx_client_loyalty_rewards_expiring ON public.client_loyalty_rewards(barbershop_id, expires_at) WHERE status = 'available' AND expires_at IS NOT NULL`,
    )
    .catch(() => {});
}


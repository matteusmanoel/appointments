import { Router, Request, Response } from "express";
import { z } from "zod";
import { pool } from "../db.js";
import { requireJwt, getBarbershopId } from "../middleware/auth.js";

const REWARD_TYPES = ["service_free", "discount_percent", "discount_fixed", "custom"] as const;
const GRANT_STATUSES = ["available", "redeemed", "expired", "canceled"] as const;
const GRANT_SOURCES = ["manual", "automatic"] as const;

const uuidParam = z.string().uuid();

const redeemBody = z.object({
  client_id: z.string().uuid(),
  service_id: z.string().uuid(),
});

const createRewardBody = z
  .object({
    name: z.string().trim().min(1, "Nome do prêmio é obrigatório").max(120),
    description: z.string().trim().max(500).nullable().optional(),
    points_required: z.number().int().min(0).max(1_000_000).nullable().optional(),
    reward_type: z.enum(REWARD_TYPES).default("custom"),
    discount_value: z.number().min(0).max(1_000_000).nullable().optional(),
    service_id: z.string().uuid().nullable().optional(),
    active: z.boolean().optional().default(true),
  })
  .superRefine((data, ctx) => {
    if (data.reward_type === "discount_percent") {
      if (data.discount_value == null || data.discount_value <= 0 || data.discount_value > 100) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["discount_value"],
          message: "Percentual de desconto deve estar entre 1 e 100",
        });
      }
    }
    if (data.reward_type === "discount_fixed") {
      if (data.discount_value == null || data.discount_value <= 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["discount_value"],
          message: "Valor do desconto deve ser maior que zero",
        });
      }
    }
  });

const updateRewardBody = z
  .object({
    name: z.string().trim().min(1, "Nome do prêmio é obrigatório").max(120).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    points_required: z.number().int().min(0).max(1_000_000).nullable().optional(),
    reward_type: z.enum(REWARD_TYPES).optional(),
    discount_value: z.number().min(0).max(1_000_000).nullable().optional(),
    service_id: z.string().uuid().nullable().optional(),
    active: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Informe ao menos um campo para atualizar",
  });

function normalizeExpiresAt(raw: string | null | undefined): string | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  // Date-only (YYYY-MM-DD): expires at end of day in America/Sao_Paulo (-03:00)
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${trimmed}T23:59:59-03:00`;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

const createGrantBody = z
  .object({
    client_id: z.string().uuid(),
    reward_id: z.string().uuid().nullable().optional(),
    reward_name: z.string().trim().min(1).max(120).optional(),
    reward_type: z.enum(REWARD_TYPES).optional(),
    discount_value: z.number().min(0).max(1_000_000).nullable().optional(),
    service_id: z.string().uuid().nullable().optional(),
    source: z.enum(GRANT_SOURCES).optional().default("manual"),
    notes: z.string().trim().max(500).nullable().optional(),
    expires_at: z.string().trim().nullable().optional(),
    deduct_points: z.boolean().optional().default(false),
  })
  .superRefine((data, ctx) => {
    if (!data.reward_id && (!data.reward_name || !data.reward_name.trim())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["reward_name"],
        message: "Selecione um prêmio cadastrado ou informe o nome do prêmio",
      });
    }
    if (data.expires_at && !normalizeExpiresAt(data.expires_at)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["expires_at"],
        message: "Data de validade inválida",
      });
    }
  });

async function expireOverdueGrants(barbershopId: string): Promise<void> {
  await pool.query(
    `UPDATE public.client_loyalty_rewards
     SET status = 'expired', updated_at = now()
     WHERE barbershop_id = $1
       AND status = 'available'
       AND expires_at IS NOT NULL
       AND expires_at < now()`,
    [barbershopId]
  );
}

export const loyaltyRouter = Router();

loyaltyRouter.use(requireJwt);

/** GET /api/loyalty/stats - estatísticas para os cards */
loyaltyRouter.get("/stats", async (req: Request, res: Response): Promise<void> => {
  const barbershopId = getBarbershopId(req);

  await expireOverdueGrants(barbershopId);

  const [
    clientsWithPoints,
    pointsThisMonth,
    serviceRedemptionsThisMonth,
    rewardsSummary,
    grantsSummary,
  ] = await Promise.all([
    pool.query(
      `SELECT COUNT(*)::int AS count FROM public.clients WHERE barbershop_id = $1 AND loyalty_points > 0`,
      [barbershopId]
    ),
    pool.query(
      `SELECT COALESCE(SUM(s.points_to_earn), 0)::int AS total
       FROM public.appointments a
       JOIN public.appointment_services aps ON aps.appointment_id = a.id
       JOIN public.services s ON s.id = aps.service_id
       WHERE a.barbershop_id = $1 AND a.status = 'completed'
         AND a.updated_at >= date_trunc('month', current_date)`,
      [barbershopId]
    ),
    pool.query(
      `SELECT COUNT(*)::int AS count
       FROM public.service_redemptions sr
       JOIN public.clients c ON c.id = sr.client_id
       WHERE c.barbershop_id = $1 AND sr.redeemed_at >= date_trunc('month', current_date)`,
      [barbershopId]
    ),
    pool.query(
      `SELECT
         COUNT(*)::int AS total_rewards,
         COUNT(*) FILTER (WHERE active = true)::int AS active_rewards
       FROM public.loyalty_rewards
       WHERE barbershop_id = $1`,
      [barbershopId]
    ),
    pool.query(
      `SELECT
         COUNT(*)::int AS total_grants,
         COUNT(*) FILTER (WHERE status = 'available')::int AS available_grants,
         COUNT(*) FILTER (
           WHERE status = 'redeemed' AND redeemed_at >= date_trunc('month', current_date)
         )::int AS redeemed_grants_this_month
       FROM public.client_loyalty_rewards
       WHERE barbershop_id = $1`,
      [barbershopId]
    ),
  ]);

  const serviceRedemptionsCount = serviceRedemptionsThisMonth.rows[0]?.count ?? 0;
  const redeemedGrantsThisMonth = grantsSummary.rows[0]?.redeemed_grants_this_month ?? 0;

  res.json({
    clients_with_points: clientsWithPoints.rows[0]?.count ?? 0,
    points_distributed_this_month: pointsThisMonth.rows[0]?.total ?? 0,
    redemptions_this_month: serviceRedemptionsCount + redeemedGrantsThisMonth,
    service_redemptions_this_month: serviceRedemptionsCount,
    redeemed_grants_this_month: redeemedGrantsThisMonth,
    active_rewards_count: rewardsSummary.rows[0]?.active_rewards ?? 0,
    total_rewards_count: rewardsSummary.rows[0]?.total_rewards ?? 0,
    available_grants_count: grantsSummary.rows[0]?.available_grants ?? 0,
    total_grants_count: grantsSummary.rows[0]?.total_grants ?? 0,
  });
});

/** GET /api/loyalty/service-rewards - serviços resgatáveis por pontos (points_to_redeem > 0) */
loyaltyRouter.get("/service-rewards", async (req: Request, res: Response): Promise<void> => {
  const barbershopId = getBarbershopId(req);
  const r = await pool.query(
    `SELECT id, name, points_to_redeem
     FROM public.services
     WHERE barbershop_id = $1 AND is_active = true
       AND points_to_redeem IS NOT NULL AND points_to_redeem > 0
     ORDER BY points_to_redeem`,
    [barbershopId]
  );
  res.json(r.rows);
});

/** GET /api/loyalty/rewards - catálogo de prêmios cadastrados */
loyaltyRouter.get("/rewards", async (req: Request, res: Response): Promise<void> => {
  const barbershopId = getBarbershopId(req);
  const activeParam = req.query.active;
  const params: unknown[] = [barbershopId];
  let activeFilter = "";

  if (activeParam === "true") {
    params.push(true);
    activeFilter = ` AND lr.active = $${params.length}`;
  } else if (activeParam === "false") {
    params.push(false);
    activeFilter = ` AND lr.active = $${params.length}`;
  }

  const r = await pool.query(
    `SELECT
       lr.id,
       lr.barbershop_id,
       lr.name,
       lr.description,
       lr.points_required,
       lr.reward_type,
       lr.discount_value::float8 AS discount_value,
       lr.service_id,
       s.name AS service_name,
       lr.active,
       lr.created_at,
       lr.updated_at,
       COALESCE(g.total_grants, 0)::int AS total_grants,
       COALESCE(g.available_grants, 0)::int AS available_grants,
       COALESCE(g.redeemed_grants, 0)::int AS redeemed_grants
     FROM public.loyalty_rewards lr
     LEFT JOIN public.services s ON s.id = lr.service_id
     LEFT JOIN (
       SELECT
         reward_id,
         COUNT(*)::int AS total_grants,
         COUNT(*) FILTER (WHERE status = 'available' AND (expires_at IS NULL OR expires_at >= now()))::int AS available_grants,
         COUNT(*) FILTER (WHERE status = 'redeemed')::int AS redeemed_grants
       FROM public.client_loyalty_rewards
       WHERE barbershop_id = $1 AND reward_id IS NOT NULL
       GROUP BY reward_id
     ) g ON g.reward_id = lr.id
     WHERE lr.barbershop_id = $1${activeFilter}
     ORDER BY lr.active DESC, lr.created_at DESC`,
    params
  );

  res.json(r.rows);
});

/** POST /api/loyalty/rewards - cadastrar prêmio no catálogo */
loyaltyRouter.post("/rewards", async (req: Request, res: Response): Promise<void> => {
  const barbershopId = getBarbershopId(req);
  const parsed = createRewardBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Dados inválidos", details: parsed.error.flatten() });
    return;
  }

  const { name, description, points_required, reward_type, discount_value, service_id, active } =
    parsed.data;

  if (service_id) {
    const svc = await pool.query(
      "SELECT id FROM public.services WHERE id = $1 AND barbershop_id = $2",
      [service_id, barbershopId]
    );
    if (svc.rows.length === 0) {
      res.status(404).json({ error: "Serviço não encontrado" });
      return;
    }
  }

  const normalizedDiscount =
    reward_type === "discount_percent" || reward_type === "discount_fixed"
      ? discount_value ?? null
      : null;

  const inserted = await pool.query(
    `INSERT INTO public.loyalty_rewards (
       barbershop_id, name, description, points_required, reward_type, discount_value, service_id, active
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING
       id, barbershop_id, name, description, points_required, reward_type,
       discount_value::float8 AS discount_value, service_id, active, created_at, updated_at`,
    [
      barbershopId,
      name,
      description ?? null,
      points_required ?? null,
      reward_type,
      normalizedDiscount,
      service_id ?? null,
      active,
    ]
  );

  const row = inserted.rows[0];
  let serviceName: string | null = null;
  if (row.service_id) {
    const svc = await pool.query("SELECT name FROM public.services WHERE id = $1", [row.service_id]);
    serviceName = svc.rows[0]?.name ?? null;
  }

  res.status(201).json({
    ...row,
    service_name: serviceName,
    total_grants: 0,
    available_grants: 0,
    redeemed_grants: 0,
  });
});

/** PATCH /api/loyalty/rewards/:id - atualizar prêmio */
loyaltyRouter.patch("/rewards/:id", async (req: Request, res: Response): Promise<void> => {
  const barbershopId = getBarbershopId(req);
  const idParsed = uuidParam.safeParse(req.params.id);
  if (!idParsed.success) {
    res.status(400).json({ error: "ID de prêmio inválido" });
    return;
  }
  const parsed = updateRewardBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Dados inválidos", details: parsed.error.flatten() });
    return;
  }

  const existing = await pool.query(
    `SELECT id, name, description, points_required, reward_type, discount_value::float8 AS discount_value, service_id, active
     FROM public.loyalty_rewards
     WHERE id = $1 AND barbershop_id = $2`,
    [idParsed.data, barbershopId]
  );
  if (existing.rows.length === 0) {
    res.status(404).json({ error: "Prêmio não encontrado" });
    return;
  }

  const current = existing.rows[0];
  const nextType = parsed.data.reward_type ?? current.reward_type;
  const nextDiscount =
    parsed.data.discount_value !== undefined ? parsed.data.discount_value : current.discount_value;

  if (nextType === "discount_percent" && (nextDiscount == null || nextDiscount <= 0 || nextDiscount > 100)) {
    res.status(400).json({ error: "Percentual de desconto deve estar entre 1 e 100" });
    return;
  }
  if (nextType === "discount_fixed" && (nextDiscount == null || nextDiscount <= 0)) {
    res.status(400).json({ error: "Valor do desconto deve ser maior que zero" });
    return;
  }

  const nextServiceId =
    parsed.data.service_id !== undefined ? parsed.data.service_id : current.service_id;

  if (nextServiceId) {
    const svc = await pool.query(
      "SELECT id FROM public.services WHERE id = $1 AND barbershop_id = $2",
      [nextServiceId, barbershopId]
    );
    if (svc.rows.length === 0) {
      res.status(404).json({ error: "Serviço não encontrado" });
      return;
    }
  }

  const normalizedDiscount =
    nextType === "discount_percent" || nextType === "discount_fixed" ? nextDiscount ?? null : null;

  const updated = await pool.query(
    `UPDATE public.loyalty_rewards
     SET
       name = $1,
       description = $2,
       points_required = $3,
       reward_type = $4,
       discount_value = $5,
       service_id = $6,
       active = $7,
       updated_at = now()
     WHERE id = $8 AND barbershop_id = $9
     RETURNING
       id, barbershop_id, name, description, points_required, reward_type,
       discount_value::float8 AS discount_value, service_id, active, created_at, updated_at`,
    [
      parsed.data.name ?? current.name,
      parsed.data.description !== undefined ? parsed.data.description : current.description,
      parsed.data.points_required !== undefined ? parsed.data.points_required : current.points_required,
      nextType,
      normalizedDiscount,
      nextServiceId ?? null,
      parsed.data.active !== undefined ? parsed.data.active : current.active,
      idParsed.data,
      barbershopId,
    ]
  );

  const row = updated.rows[0];
  let serviceName: string | null = null;
  if (row.service_id) {
    const svc = await pool.query("SELECT name FROM public.services WHERE id = $1", [row.service_id]);
    serviceName = svc.rows[0]?.name ?? null;
  }

  res.json({
    ...row,
    service_name: serviceName,
  });
});

/** DELETE /api/loyalty/rewards/:id - remover prêmio do catálogo (mantém histórico de atribuições) */
loyaltyRouter.delete("/rewards/:id", async (req: Request, res: Response): Promise<void> => {
  const barbershopId = getBarbershopId(req);
  const idParsed = uuidParam.safeParse(req.params.id);
  if (!idParsed.success) {
    res.status(400).json({ error: "ID de prêmio inválido" });
    return;
  }

  const deleted = await pool.query(
    "DELETE FROM public.loyalty_rewards WHERE id = $1 AND barbershop_id = $2 RETURNING id",
    [idParsed.data, barbershopId]
  );
  if (deleted.rows.length === 0) {
    res.status(404).json({ error: "Prêmio não encontrado" });
    return;
  }

  res.json({ deleted: true, id: deleted.rows[0].id });
});

/** GET /api/loyalty/grants - listar prêmios atribuídos a clientes */
loyaltyRouter.get("/grants", async (req: Request, res: Response): Promise<void> => {
  const barbershopId = getBarbershopId(req);
  await expireOverdueGrants(barbershopId);

  const clientId = typeof req.query.client_id === "string" ? req.query.client_id.trim() : "";
  const status = typeof req.query.status === "string" ? req.query.status.trim() : "";
  const rewardId = typeof req.query.reward_id === "string" ? req.query.reward_id.trim() : "";
  const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
  const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 200);

  if (clientId && !uuidParam.safeParse(clientId).success) {
    res.status(400).json({ error: "client_id inválido" });
    return;
  }
  if (rewardId && !uuidParam.safeParse(rewardId).success) {
    res.status(400).json({ error: "reward_id inválido" });
    return;
  }
  if (status && !(GRANT_STATUSES as readonly string[]).includes(status)) {
    res.status(400).json({ error: "status inválido" });
    return;
  }

  const params: unknown[] = [barbershopId];
  const conditions: string[] = ["clr.barbershop_id = $1"];

  if (clientId) {
    params.push(clientId);
    conditions.push(`clr.client_id = $${params.length}`);
  }
  if (status) {
    params.push(status);
    conditions.push(`clr.status = $${params.length}`);
  }
  if (rewardId) {
    params.push(rewardId);
    conditions.push(`clr.reward_id = $${params.length}`);
  }
  if (search) {
    params.push(`%${search}%`);
    conditions.push(`(c.name ILIKE $${params.length} OR c.phone ILIKE $${params.length} OR clr.reward_name ILIKE $${params.length})`);
  }

  params.push(limit);

  const r = await pool.query(
    `SELECT
       clr.id,
       clr.barbershop_id,
       clr.client_id,
       c.name AS client_name,
       c.phone AS client_phone,
       clr.reward_id,
       clr.reward_name,
       clr.reward_type,
       clr.discount_value::float8 AS discount_value,
       clr.service_id,
       s.name AS service_name,
       clr.points_spent,
       clr.status,
       clr.source,
       clr.notes,
       clr.granted_by,
       clr.granted_at,
       clr.redeemed_at,
       clr.expires_at
     FROM public.client_loyalty_rewards clr
     JOIN public.clients c ON c.id = clr.client_id
     LEFT JOIN public.services s ON s.id = clr.service_id
     WHERE ${conditions.join(" AND ")}
     ORDER BY
       CASE clr.status WHEN 'available' THEN 0 WHEN 'redeemed' THEN 1 WHEN 'expired' THEN 2 ELSE 3 END,
       clr.granted_at DESC
     LIMIT $${params.length}`,
    params
  );

  res.json(r.rows);
});

/** POST /api/loyalty/grants - atribuir prêmio manualmente (ou por pontos) a um cliente */
loyaltyRouter.post("/grants", async (req: Request, res: Response): Promise<void> => {
  const barbershopId = getBarbershopId(req);
  const parsed = createGrantBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Dados inválidos", details: parsed.error.flatten() });
    return;
  }

  const {
    client_id,
    reward_id,
    reward_name,
    reward_type,
    discount_value,
    service_id,
    source,
    notes,
    expires_at,
    deduct_points,
  } = parsed.data;

  const clientRes = await pool.query(
    "SELECT id, name, phone, loyalty_points FROM public.clients WHERE id = $1 AND barbershop_id = $2",
    [client_id, barbershopId]
  );
  if (clientRes.rows.length === 0) {
    res.status(404).json({ error: "Cliente não encontrado" });
    return;
  }
  const clientRow = clientRes.rows[0];

  let catalogReward: {
    id: string;
    name: string;
    points_required: number | null;
    reward_type: (typeof REWARD_TYPES)[number];
    discount_value: number | null;
    service_id: string | null;
  } | null = null;

  if (reward_id) {
    const rw = await pool.query(
      `SELECT id, name, points_required, reward_type, discount_value::float8 AS discount_value, service_id
       FROM public.loyalty_rewards
       WHERE id = $1 AND barbershop_id = $2`,
      [reward_id, barbershopId]
    );
    if (rw.rows.length === 0) {
      res.status(404).json({ error: "Prêmio não encontrado" });
      return;
    }
    catalogReward = rw.rows[0];
  }

  const finalRewardName = (reward_name?.trim() || catalogReward?.name || "").trim();
  const finalRewardType = reward_type ?? catalogReward?.reward_type ?? "custom";
  const finalDiscountValue =
    discount_value !== undefined ? discount_value : catalogReward?.discount_value ?? null;
  const finalServiceId =
    service_id !== undefined ? service_id : catalogReward?.service_id ?? null;

  if (finalServiceId) {
    const svc = await pool.query(
      "SELECT id FROM public.services WHERE id = $1 AND barbershop_id = $2",
      [finalServiceId, barbershopId]
    );
    if (svc.rows.length === 0) {
      res.status(404).json({ error: "Serviço não encontrado" });
      return;
    }
  }

  const pointsToDeduct =
    deduct_points && catalogReward?.points_required && catalogReward.points_required > 0
      ? catalogReward.points_required
      : 0;

  if (pointsToDeduct > 0) {
    const currentPoints = clientRow.loyalty_points ?? 0;
    if (currentPoints < pointsToDeduct) {
      res.status(400).json({
        error: "Pontos insuficientes",
        required: pointsToDeduct,
        current: currentPoints,
      });
      return;
    }
  }

  const normalizedExpiresAt = normalizeExpiresAt(expires_at);
  const grantedBy = req.auth?.profileId ?? null;

  let insertedId: string;
  if (pointsToDeduct > 0) {
    const dbClient = await pool.connect();
    try {
      await dbClient.query("BEGIN");
      const deducted = await dbClient.query(
        `UPDATE public.clients
         SET loyalty_points = loyalty_points - $1, updated_at = now()
         WHERE id = $2 AND barbershop_id = $3 AND loyalty_points >= $1
         RETURNING loyalty_points`,
        [pointsToDeduct, client_id, barbershopId]
      );
      if (deducted.rows.length === 0) {
        await dbClient.query("ROLLBACK");
        res.status(400).json({ error: "Pontos insuficientes" });
        return;
      }
      const ins = await dbClient.query(
        `INSERT INTO public.client_loyalty_rewards (
           barbershop_id, client_id, reward_id, reward_name, reward_type,
           discount_value, service_id, points_spent, status, source, notes, granted_by, expires_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'available', $9, $10, $11, $12)
         RETURNING id`,
        [
          barbershopId,
          client_id,
          catalogReward?.id ?? null,
          finalRewardName,
          finalRewardType,
          finalDiscountValue,
          finalServiceId,
          pointsToDeduct,
          source,
          notes ?? null,
          grantedBy,
          normalizedExpiresAt,
        ]
      );
      insertedId = ins.rows[0].id;
      await dbClient.query("COMMIT");
    } catch (e) {
      await dbClient.query("ROLLBACK");
      throw e;
    } finally {
      dbClient.release();
    }
  } else {
    const ins = await pool.query(
      `INSERT INTO public.client_loyalty_rewards (
         barbershop_id, client_id, reward_id, reward_name, reward_type,
         discount_value, service_id, points_spent, status, source, notes, granted_by, expires_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, 0, 'available', $8, $9, $10, $11)
       RETURNING id`,
      [
        barbershopId,
        client_id,
        catalogReward?.id ?? null,
        finalRewardName,
        finalRewardType,
        finalDiscountValue,
        finalServiceId,
        source,
        notes ?? null,
        grantedBy,
        normalizedExpiresAt,
      ]
    );
    insertedId = ins.rows[0].id;
  }

  const created = await pool.query(
    `SELECT
       clr.id,
       clr.barbershop_id,
       clr.client_id,
       c.name AS client_name,
       c.phone AS client_phone,
       clr.reward_id,
       clr.reward_name,
       clr.reward_type,
       clr.discount_value::float8 AS discount_value,
       clr.service_id,
       s.name AS service_name,
       clr.points_spent,
       clr.status,
       clr.source,
       clr.notes,
       clr.granted_by,
       clr.granted_at,
       clr.redeemed_at,
       clr.expires_at
     FROM public.client_loyalty_rewards clr
     JOIN public.clients c ON c.id = clr.client_id
     LEFT JOIN public.services s ON s.id = clr.service_id
     WHERE clr.id = $1`,
    [insertedId]
  );

  res.status(201).json(created.rows[0]);
});

/** PATCH /api/loyalty/grants/:id/redeem - marcar prêmio atribuído como resgatado */
loyaltyRouter.patch("/grants/:id/redeem", async (req: Request, res: Response): Promise<void> => {
  const barbershopId = getBarbershopId(req);
  const idParsed = uuidParam.safeParse(req.params.id);
  if (!idParsed.success) {
    res.status(400).json({ error: "ID de atribuição inválido" });
    return;
  }

  await expireOverdueGrants(barbershopId);

  const existing = await pool.query(
    `SELECT id, status FROM public.client_loyalty_rewards WHERE id = $1 AND barbershop_id = $2`,
    [idParsed.data, barbershopId]
  );
  if (existing.rows.length === 0) {
    res.status(404).json({ error: "Prêmio atribuído não encontrado" });
    return;
  }

  const currentStatus = existing.rows[0].status;
  if (currentStatus !== "available") {
    res.status(409).json({
      error:
        currentStatus === "redeemed"
          ? "Este prêmio já foi resgatado"
          : currentStatus === "expired"
            ? "Este prêmio está expirado"
            : "Este prêmio foi cancelado",
    });
    return;
  }

  await pool.query(
    `UPDATE public.client_loyalty_rewards
     SET status = 'redeemed', redeemed_at = now(), updated_at = now()
     WHERE id = $1 AND barbershop_id = $2`,
    [idParsed.data, barbershopId]
  );

  const updated = await pool.query(
    `SELECT
       clr.id,
       clr.barbershop_id,
       clr.client_id,
       c.name AS client_name,
       c.phone AS client_phone,
       clr.reward_id,
       clr.reward_name,
       clr.reward_type,
       clr.discount_value::float8 AS discount_value,
       clr.service_id,
       s.name AS service_name,
       clr.points_spent,
       clr.status,
       clr.source,
       clr.notes,
       clr.granted_by,
       clr.granted_at,
       clr.redeemed_at,
       clr.expires_at
     FROM public.client_loyalty_rewards clr
     JOIN public.clients c ON c.id = clr.client_id
     LEFT JOIN public.services s ON s.id = clr.service_id
     WHERE clr.id = $1`,
    [idParsed.data]
  );

  res.json(updated.rows[0]);
});

/** PATCH /api/loyalty/grants/:id/cancel - cancelar/revogar prêmio disponível */
loyaltyRouter.patch("/grants/:id/cancel", async (req: Request, res: Response): Promise<void> => {
  const barbershopId = getBarbershopId(req);
  const idParsed = uuidParam.safeParse(req.params.id);
  if (!idParsed.success) {
    res.status(400).json({ error: "ID de atribuição inválido" });
    return;
  }

  await expireOverdueGrants(barbershopId);

  const existing = await pool.query(
    `SELECT id, status FROM public.client_loyalty_rewards WHERE id = $1 AND barbershop_id = $2`,
    [idParsed.data, barbershopId]
  );
  if (existing.rows.length === 0) {
    res.status(404).json({ error: "Prêmio atribuído não encontrado" });
    return;
  }

  const currentStatus = existing.rows[0].status;
  if (currentStatus !== "available") {
    res.status(409).json({
      error: "Somente prêmios disponíveis podem ser cancelados",
    });
    return;
  }

  await pool.query(
    `UPDATE public.client_loyalty_rewards
     SET status = 'canceled', updated_at = now()
     WHERE id = $1 AND barbershop_id = $2`,
    [idParsed.data, barbershopId]
  );

  const updated = await pool.query(
    `SELECT
       clr.id,
       clr.barbershop_id,
       clr.client_id,
       c.name AS client_name,
       c.phone AS client_phone,
       clr.reward_id,
       clr.reward_name,
       clr.reward_type,
       clr.discount_value::float8 AS discount_value,
       clr.service_id,
       s.name AS service_name,
       clr.points_spent,
       clr.status,
       clr.source,
       clr.notes,
       clr.granted_by,
       clr.granted_at,
       clr.redeemed_at,
       clr.expires_at
     FROM public.client_loyalty_rewards clr
     JOIN public.clients c ON c.id = clr.client_id
     LEFT JOIN public.services s ON s.id = clr.service_id
     WHERE clr.id = $1`,
    [idParsed.data]
  );

  res.json(updated.rows[0]);
});

/** GET /api/loyalty/ranking - top clientes por pontos */
loyaltyRouter.get("/ranking", async (req: Request, res: Response): Promise<void> => {
  const barbershopId = getBarbershopId(req);
  const limit = Math.min(Number(req.query.limit) || 50, 100);
  const r = await pool.query(
    `SELECT id, name, phone, loyalty_points
     FROM public.clients
     WHERE barbershop_id = $1
     ORDER BY loyalty_points DESC
     LIMIT $2`,
    [barbershopId, limit]
  );
  res.json(r.rows);
});

/** POST /api/loyalty/redeem - resgatar pontos por um serviço */
loyaltyRouter.post("/redeem", async (req: Request, res: Response): Promise<void> => {
  const barbershopId = getBarbershopId(req);
  const parsed = redeemBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  const { client_id, service_id } = parsed.data;

  const client = await pool.query(
    "SELECT id, loyalty_points FROM public.clients WHERE id = $1 AND barbershop_id = $2",
    [client_id, barbershopId]
  );
  if (client.rows.length === 0) {
    res.status(404).json({ error: "Cliente não encontrado" });
    return;
  }

  const service = await pool.query(
    "SELECT id, name, points_to_redeem FROM public.services WHERE id = $1 AND barbershop_id = $2",
    [service_id, barbershopId]
  );
  if (service.rows.length === 0) {
    res.status(404).json({ error: "Serviço não encontrado" });
    return;
  }

  const pointsRequired = service.rows[0].points_to_redeem;
  if (pointsRequired == null || pointsRequired <= 0) {
    res.status(400).json({ error: "Este serviço não está disponível para resgate" });
    return;
  }

  const currentPoints = client.rows[0].loyalty_points ?? 0;
  if (currentPoints < pointsRequired) {
    res.status(400).json({
      error: "Pontos insuficientes",
      required: pointsRequired,
      current: currentPoints,
    });
    return;
  }

  await pool.query("BEGIN");
  try {
    await pool.query(
      "UPDATE public.clients SET loyalty_points = loyalty_points - $1, updated_at = now() WHERE id = $2",
      [pointsRequired, client_id]
    );
    await pool.query(
      `INSERT INTO public.service_redemptions (client_id, service_id, points_spent)
       VALUES ($1, $2, $3)
       RETURNING id, client_id, service_id, points_spent, redeemed_at`,
      [client_id, service_id, pointsRequired]
    );
    await pool.query("COMMIT");
  } catch (e) {
    await pool.query("ROLLBACK");
    throw e;
  }

  const redemption = await pool.query(
    `SELECT sr.id, sr.client_id, sr.service_id, sr.points_spent, sr.redeemed_at,
            c.name AS client_name, s.name AS service_name
     FROM public.service_redemptions sr
     JOIN public.clients c ON c.id = sr.client_id
     JOIN public.services s ON s.id = sr.service_id
     WHERE sr.client_id = $1 AND sr.service_id = $2
     ORDER BY sr.redeemed_at DESC LIMIT 1`,
    [client_id, service_id]
  );

  res.status(201).json(redemption.rows[0]);
});

/** GET /api/loyalty/redemptions - resgates recentes */
loyaltyRouter.get("/redemptions", async (req: Request, res: Response): Promise<void> => {
  const barbershopId = getBarbershopId(req);
  const limit = Math.min(Number(req.query.limit) || 50, 100);
  const r = await pool.query(
    `SELECT sr.id, sr.client_id, sr.service_id, sr.points_spent, sr.redeemed_at,
            c.name AS client_name, s.name AS service_name
     FROM public.service_redemptions sr
     JOIN public.clients c ON c.id = sr.client_id
     JOIN public.services s ON s.id = sr.service_id
     WHERE c.barbershop_id = $1
     ORDER BY sr.redeemed_at DESC
     LIMIT $2`,
    [barbershopId, limit]
  );
  res.json(r.rows);
});

import { Router, Request, Response } from "express";
import { z } from "zod";
import OpenAI from "openai";
import { pool } from "../db.js";
import { config } from "../config.js";
import { requireJwt, getBarbershopId } from "../middleware/auth.js";
import { ADMIN_MANAGER, requireRole } from "../middleware/rbac.js";
import { envInt, rateLimitMiddleware } from "../lib/rate-limit.js";
import {
  deterministicTurn,
  draftSchema,
  emptyDraft,
  llmTurn,
  sanitizeHistory,
  stageSchema,
  toBusinessHours,
  type ChatClient,
  type SetupDraft,
} from "../lib/onboarding-assistant.js";

const chatBody = z.object({
  message: z.string().max(1000),
  draft: draftSchema.optional(),
  stage: stageSchema.optional(),
  // Histórico recente opcional (retrocompatível). Itens além dos limites são truncados, não rejeitados.
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string(),
      }),
    )
    .max(200)
    .optional(),
});
const applyBody = z.object({ draft: draftSchema });

export const onboardingRouter = Router();
onboardingRouter.use(requireJwt);
onboardingRouter.use(requireRole(...ADMIN_MANAGER));

// Nunca registra o conteúdo das mensagens (pode ter dado pessoal).
// Limita custo de LLM e abuso: 40 mensagens / 10 min por barbearia.
const aiChatRateLimit = rateLimitMiddleware((req) => [
  {
    bucket: `onboarding-ai:${req.auth?.barbershopId ?? "anon"}`,
    max: envInt("ONBOARDING_AI_RATE_MAX", 40),
    windowMs: 10 * 60_000,
  },
]);

onboardingRouter.post("/ai-chat", aiChatRateLimit, async (req: Request, res: Response): Promise<void> => {
  const parsed = chatBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body" });
    return;
  }
  const draft: SetupDraft = parsed.data.draft ?? emptyDraft();
  const stage = parsed.data.stage ?? "whatsapp";
  if (config.openaiApiKey) {
    const client = new OpenAI({ apiKey: config.openaiApiKey, timeout: 15000 }) as unknown as ChatClient;
    res.json(await llmTurn(client, draft, stage, parsed.data.message, sanitizeHistory(parsed.data.history)));
    return;
  }
  res.json({ ...deterministicTurn(draft, stage, parsed.data.message), mode: "guided" });
});

onboardingRouter.post("/ai-chat/apply", async (req: Request, res: Response): Promise<void> => {
  const parsed = applyBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body" });
    return;
  }
  const { draft } = parsed.data;
  const barbershopId = getBarbershopId(req);
  const client = await pool.connect();
  let barbers = 0;
  let services = 0;
  try {
    await client.query("BEGIN");
    if (draft.whatsapp) {
      await client.query("UPDATE public.barbershops SET phone = $1, updated_at = now() WHERE id = $2", [
        draft.whatsapp,
        barbershopId,
      ]);
    }
    if (draft.hours) {
      await client.query("UPDATE public.barbershops SET business_hours = $1::jsonb, updated_at = now() WHERE id = $2", [
        JSON.stringify(toBusinessHours(draft.hours)),
        barbershopId,
      ]);
    }
    const existingBarbers = await client.query("SELECT lower(name) AS n FROM public.barbers WHERE barbershop_id = $1", [
      barbershopId,
    ]);
    const haveB = new Set<string>(existingBarbers.rows.map((r: { n: string }) => r.n.trim()));
    for (const name of draft.barbers) {
      const key = name.trim().toLowerCase();
      if (haveB.has(key)) continue;
      haveB.add(key);
      await client.query(
        `INSERT INTO public.barbers (barbershop_id, name, status, commission_percentage) VALUES ($1, $2, $3, $4)`,
        [barbershopId, name.trim(), "active", 40],
      );
      barbers++;
    }
    const existingServices = await client.query("SELECT lower(name) AS n FROM public.services WHERE barbershop_id = $1", [
      barbershopId,
    ]);
    const haveS = new Set<string>(existingServices.rows.map((r: { n: string }) => r.n.trim()));
    for (const s of draft.services) {
      const key = s.name.trim().toLowerCase();
      if (haveS.has(key)) continue;
      haveS.add(key);
      await client.query(
        `INSERT INTO public.services (barbershop_id, name, description, price, duration_minutes, commission_percentage, category, is_active, points_to_earn, points_to_redeem)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [barbershopId, s.name.trim(), null, s.price, s.duration_minutes, 40, categoryFor(s.name), true, 0, null],
      );
      services++;
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    console.error("[onboarding] apply failed:", err instanceof Error ? err.message : "erro");
    res.status(500).json({ error: "Não foi possível salvar a configuração" });
    return;
  } finally {
    client.release();
  }
  res.json({ ok: true, created: { barbers, services }, next: "connect_whatsapp" });
});

function categoryFor(name: string): "corte" | "barba" | "combo" {
  const n = name.toLowerCase();
  if (n.includes("barba") && (n.includes("corte") || n.includes("cabelo"))) return "combo";
  if (n.includes("barba")) return "barba";
  return "corte";
}

import { Router, Request, Response } from "express";
import { z } from "zod";
import { pool } from "../db.js";
import { requireJwt, getBarbershopId, getBarbershopScope } from "../middleware/auth.js";
import { ADMIN_MANAGER, ALL_ROLES, READ_METHODS, accessRules } from "../middleware/rbac.js";
import { requireTenantRefs, uuidParam } from "../lib/tenant-refs.js";
import {
  clearEntityPhoto,
  findBarberInScope,
  scheduleBarberPhotoSync,
  syncBarberPhotoManual,
  uploadEntityPhoto,
} from "../clients/barber-photo.js";

type Scope = { single: string } | { all: string[] };
const scopeIds = (scope: Scope): string[] => ("all" in scope ? scope.all : [scope.single]);

const createBody = z.object({
  name: z.string().min(1),
  phone: z.string().optional(),
  email: z.string().email().optional().or(z.literal("")),
  status: z.enum(["active", "inactive", "break"]).optional(),
  commission_percentage: z.number().int().min(0).max(100).optional(),
  schedule: z.record(z.unknown()).optional(),
  barbershop_id: z.string().uuid().optional(),
  /** Foto (URL). O painel usa POST /api/barbers/:id/photo; mantido para compatibilidade. */
  photo_url: z.string().max(2000).nullable().optional(),
});
const updateBody = createBody.partial();

export const barbersRouter = Router();

barbersRouter.use(requireJwt);
// RBAC: equipe (barbeiros) — todos leem; criar/editar/excluir só admin/manager.
barbersRouter.use(accessRules([{ methods: READ_METHODS, path: /^\//, roles: ALL_ROLES }], ADMIN_MANAGER));
barbersRouter.param("id", uuidParam);

barbersRouter.get("/", async (req: Request, res: Response): Promise<void> => {
  let scope: { single: string } | { all: string[] };
  try {
    scope = await getBarbershopScope(req);
  } catch {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const ids = "all" in scope ? scope.all : [scope.single];
  const r = await pool.query(
    `SELECT b.id, b.barbershop_id, b.name, b.phone, b.email, b.avatar_url, b.photo_url, b.status, b.commission_percentage, b.schedule, b.created_at, b.updated_at
     ${"all" in scope ? ", bs.name AS barbershop_name" : ""}
     FROM public.barbers b
     ${"all" in scope ? "JOIN public.barbershops bs ON bs.id = b.barbershop_id" : ""}
     WHERE b.barbershop_id = ANY($1::uuid[]) ORDER BY b.name`,
    [ids]
  );
  res.json(r.rows);
});

barbersRouter.post("/", async (req: Request, res: Response): Promise<void> => {
  let scope: { single: string } | { all: string[] };
  try {
    scope = await getBarbershopScope(req);
  } catch {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const parsed = createBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  let barbershopId: string;
  if ("all" in scope) {
    const bodyBarbershopId = parsed.data.barbershop_id;
    if (!bodyBarbershopId || !scope.all.includes(bodyBarbershopId)) {
      res.status(400).json({ error: "barbershop_id obrigatório e deve ser uma filial da sua conta" });
      return;
    }
    barbershopId = bodyBarbershopId;
  } else {
    barbershopId = scope.single;
  }
  const { name, phone, email, status, commission_percentage, schedule, photo_url } = parsed.data;
  const photo = photo_url ? photo_url : null;
  const r = await pool.query(
    `INSERT INTO public.barbers (barbershop_id, name, phone, email, status, commission_percentage, schedule, photo_url, avatar_url)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $8)
     RETURNING id, barbershop_id, name, phone, email, avatar_url, photo_url, status, commission_percentage, schedule, created_at, updated_at`,
    [
      barbershopId,
      name,
      phone ?? null,
      email === "" ? null : email ?? null,
      status ?? "active",
      commission_percentage ?? 40,
      schedule ? JSON.stringify(schedule) : null,
      photo,
    ]
  );
  const created = r.rows[0];
  // Foto do WhatsApp em segundo plano (não segura a resposta).
  if (created && created.phone && !created.photo_url) scheduleBarberPhotoSync(barbershopId, created.id);
  res.status(201).json(created);
});

barbersRouter.get("/:id", async (req: Request, res: Response): Promise<void> => {
  let scope: { single: string } | { all: string[] };
  try {
    scope = await getBarbershopScope(req);
  } catch {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const ids = "all" in scope ? scope.all : [scope.single];
  const r = await pool.query(
    `SELECT id, barbershop_id, name, phone, email, avatar_url, photo_url, status, commission_percentage, schedule, created_at, updated_at
     FROM public.barbers WHERE id = $1 AND barbershop_id = ANY($2::uuid[])`,
    [req.params.id, ids]
  );
  if (r.rows.length === 0) {
    res.status(404).json({ error: "Barber not found" });
    return;
  }
  res.json(r.rows[0]);
});

barbersRouter.patch("/:id", async (req: Request, res: Response): Promise<void> => {
  let scope: { single: string } | { all: string[] };
  try {
    scope = await getBarbershopScope(req);
  } catch {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const ids = "all" in scope ? scope.all : [scope.single];
  const parsed = updateBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  const updates: string[] = [];
  const values: unknown[] = [];
  let i = 1;
  const allowed = ["name", "phone", "email", "status", "commission_percentage", "schedule", "photo_url"];
  for (const key of allowed) {
    const v = (parsed.data as Record<string, unknown>)[key];
    if (v === undefined) continue;
    if (key === "schedule") {
      updates.push(`schedule = $${i++}::jsonb`);
      values.push(JSON.stringify(v));
    } else {
      updates.push(`${key} = $${i++}`);
      values.push(v === "" ? null : v);
      if (key === "photo_url") {
        updates.push(`avatar_url = $${i++}`);
        values.push(v === "" ? null : v);
      }
    }
  }
  if (updates.length === 0) {
    const r = await pool.query(
      "SELECT * FROM public.barbers WHERE id = $1 AND barbershop_id = ANY($2::uuid[])",
      [req.params.id, ids]
    );
    if (r.rows.length === 0) res.status(404).json({ error: "Barber not found" });
    else res.json(r.rows[0]);
    return;
  }
  values.push(req.params.id, ids);
  const r = await pool.query(
    `UPDATE public.barbers SET ${updates.join(", ")}, updated_at = now() WHERE id = $${i} AND barbershop_id = ANY($${i + 1}::uuid[]) RETURNING *`,
    values
  );
  if (r.rows.length === 0) {
    res.status(404).json({ error: "Barber not found" });
    return;
  }
  const updated = r.rows[0];
  if (updated.phone && !updated.photo_url) scheduleBarberPhotoSync(updated.barbershop_id, updated.id);
  res.json(updated);
});

/**
 * POST /api/barbers/:id/sync-photo — busca a foto de perfil do WhatsApp do barbeiro (Uazapi/Evolution)
 * e copia para o S3. Resposta: { photo_url }.
 */
barbersRouter.post("/:id/sync-photo", async (req: Request, res: Response): Promise<void> => {
  let scope: Scope;
  try {
    scope = await getBarbershopScope(req);
  } catch {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const barber = await findBarberInScope(req.params.id, scopeIds(scope));
  if (!barber) {
    res.status(404).json({ error: "Barber not found" });
    return;
  }
  const result = await syncBarberPhotoManual(barber);
  if (result.status !== 200) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json({ photo_url: result.photo_url });
});

/**
 * POST /api/barbers/:id/photo — upload manual. Body JSON: { image_base64, content_type? } (ou data URL).
 * Resposta: { photo_url }.
 */
barbersRouter.post("/:id/photo", async (req: Request, res: Response): Promise<void> => {
  let scope: Scope;
  try {
    scope = await getBarbershopScope(req);
  } catch {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const barber = await findBarberInScope(req.params.id, scopeIds(scope));
  if (!barber) {
    res.status(404).json({ error: "Barber not found" });
    return;
  }
  const result = await uploadEntityPhoto("barbers", barber.barbershop_id, barber.id, req.body);
  if (result.status !== 200) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json({ photo_url: result.photo_url });
});

/** DELETE /api/barbers/:id/photo — remove a foto. Resposta: { photo_url: null }. */
barbersRouter.delete("/:id/photo", async (req: Request, res: Response): Promise<void> => {
  let scope: Scope;
  try {
    scope = await getBarbershopScope(req);
  } catch {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const barber = await findBarberInScope(req.params.id, scopeIds(scope));
  if (!barber) {
    res.status(404).json({ error: "Barber not found" });
    return;
  }
  await clearEntityPhoto("barbers", barber.barbershop_id, barber.id, barber.photo_url);
  res.json({ photo_url: null });
});

barbersRouter.delete("/:id", async (req: Request, res: Response): Promise<void> => {
  let scope: { single: string } | { all: string[] };
  try {
    scope = await getBarbershopScope(req);
  } catch {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const ids = "all" in scope ? scope.all : [scope.single];
  const r = await pool.query(
    "DELETE FROM public.barbers WHERE id = $1 AND barbershop_id = ANY($2::uuid[]) RETURNING id",
    [req.params.id, ids]
  );
  if (r.rows.length === 0) {
    res.status(404).json({ error: "Barber not found" });
    return;
  }
  res.status(204).send();
});

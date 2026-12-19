import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";

const storeUploadedPhoto = vi.fn();
const deleteStoredPhoto = vi.fn();
const persistClientPhoto = vi.fn();
const fetchContactPhotoFromProvider = vi.fn();

vi.mock("../clients/client-photo-storage.js", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../clients/client-photo-storage.js")>();
  return {
    ...orig,
    storeUploadedPhoto: (...a: unknown[]) => storeUploadedPhoto(...a),
    deleteStoredPhoto: (...a: unknown[]) => deleteStoredPhoto(...a),
    persistClientPhoto: (...a: unknown[]) => persistClientPhoto(...a),
  };
});
vi.mock("../clients/sync-contact-photo.js", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../clients/sync-contact-photo.js")>();
  return { ...orig, fetchContactPhotoFromProvider: (...a: unknown[]) => fetchContactPhotoFromProvider(...a) };
});
vi.mock("../integrations/whatsapp/noop-outbound.js", () => ({ isNoopWhatsAppOutbound: () => true }));

import { app } from "../app.js";
import { pool } from "../db.js";
import { config } from "../config.js";
import { MAX_UPLOAD_PHOTO_BYTES, sniffImageType, validatePhotoUpload } from "../clients/photo-upload.js";
import { syncBarberPhotoIfMissing, syncBarberPhotoManual } from "../clients/barber-photo.js";

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 2)]);
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.from([0, 0, 0, 0]), Buffer.from("WEBP"), Buffer.alloc(32, 3)]);
const GIF = Buffer.concat([Buffer.from("GIF89a"), Buffer.alloc(32)]);

describe("validação do upload de foto", () => {
  it("aceita JPEG, PNG e WebP em base64 puro", () => {
    for (const [buf, type] of [[JPEG, "image/jpeg"], [PNG, "image/png"], [WEBP, "image/webp"]] as const) {
      const r = validatePhotoUpload({ image_base64: buf.toString("base64") });
      expect(r.ok).toBe(true);
      if (r.ok) {
        expect(r.contentType).toBe(type);
        expect(r.body.equals(buf)).toBe(true);
      }
    }
  });

  it("aceita data URL e usa o tipo real dos magic bytes", () => {
    const r = validatePhotoUpload({ image_base64: `data:image/png;base64,${PNG.toString("base64")}` });
    expect(r).toMatchObject({ ok: true, contentType: "image/png" });
    const jpg = validatePhotoUpload({ image_base64: JPEG.toString("base64"), content_type: "image/jpg" });
    expect(jpg).toMatchObject({ ok: true, contentType: "image/jpeg" });
  });

  it("recusa corpo sem image_base64, base64 inválido e data URL sem base64", () => {
    expect(validatePhotoUpload({})).toMatchObject({ ok: false, status: 400 });
    expect(validatePhotoUpload({ image_base64: "%%%não-base64%%%" })).toMatchObject({ ok: false, status: 400 });
    expect(validatePhotoUpload({ image_base64: "data:image/png,abc" })).toMatchObject({ ok: false, status: 400 });
  });

  it("recusa formatos fora de JPEG/PNG/WebP (declarado ou real)", () => {
    expect(validatePhotoUpload({ image_base64: GIF.toString("base64") })).toMatchObject({ ok: false, status: 415 });
    expect(
      validatePhotoUpload({ image_base64: PNG.toString("base64"), content_type: "image/svg+xml" }),
    ).toMatchObject({ ok: false, status: 415 });
    expect(sniffImageType(GIF)).toBeNull();
  });

  it("recusa imagem acima de 5 MB", () => {
    const big = Buffer.concat([JPEG, Buffer.alloc(MAX_UPLOAD_PHOTO_BYTES, 0)]);
    expect(validatePhotoUpload({ image_base64: big.toString("base64") })).toMatchObject({ ok: false, status: 413 });
  });
});

let dbOk = false;
let shop = "";
let otherShop = "";
let barberId = "";
let clientId = "";

const token = (shopId: string, role = "admin") =>
  jwt.sign({ profileId: "00000000-0000-4000-8000-000000000000", barbershopId: shopId, role, email: "t`test.com" }, config.jwtSecret ?? "test-secret");

beforeAll(async () => {
  try {
    const s = await pool.query<{ id: string }>(
      `INSERT INTO public.barbershops (name, phone, slug) VALUES ('LN37 Fotos', '5545999991111', 'ln37-fotos-' || substr(gen_random_uuid()::text, 1, 8)) RETURNING id`,
    );
    shop = s.rows[0]!.id;
    const o = await pool.query<{ id: string }>(
      `INSERT INTO public.barbershops (name, phone, slug) VALUES ('LN37 Outra', '5545999992222', 'ln37-outra-' || substr(gen_random_uuid()::text, 1, 8)) RETURNING id`,
    );
    otherShop = o.rows[0]!.id;
    dbOk = true;
  } catch (e) {
    throw new Error(`Postgres local indisponível — estes testes não podem passar sem o banco: ${e instanceof Error ? e.message : e}`);
  }
});

afterAll(async () => {
  if (!dbOk) return;
  await pool.query(`DELETE FROM public.barbershops WHERE id = ANY($1::uuid[])`, [[shop, otherShop]]).catch(() => {});
});

beforeEach(async () => {
  vi.clearAllMocks();
  storeUploadedPhoto.mockImplementation(async (s: string, id: string) => `https://api.example.com/api/public/client-photos/${s}/${id}/sig?v=1`);
  deleteStoredPhoto.mockResolvedValue(undefined);
  persistClientPhoto.mockResolvedValue(null);
  if (!dbOk) return;
  await pool.query(`DELETE FROM public.barbers WHERE barbershop_id = $1`, [shop]);
  await pool.query(`DELETE FROM public.clients WHERE barbershop_id = $1`, [shop]);
  const b = await pool.query<{ id: string }>(
    `INSERT INTO public.barbers (barbershop_id, name, phone) VALUES ($1, 'João', '45999990000') RETURNING id`,
    [shop],
  );
  barberId = b.rows[0]!.id;
  const c = await pool.query<{ id: string }>(
    `INSERT INTO public.clients (barbershop_id, name, phone) VALUES ($1, 'Cliente', '5545988880000') RETURNING id`,
    [shop],
  );
  clientId = c.rows[0]!.id;
});

describe("upload e remoção manual de foto (rotas)", () => {
  it("POST /api/clients/:id/photo grava e devolve { photo_url }; GET lista a foto", async () => {
    const res = await request(app)
      .post(`/api/clients/${clientId}/photo`)
      .set("Authorization", `Bearer ${token(shop, "attendant")}`)
      .send({ image_base64: `data:image/jpeg;base64,${JPEG.toString("base64")}` });
    expect(res.status).toBe(200);
    expect(res.body.photo_url).toContain(`/api/public/client-photos/${shop}/${clientId}/`);
    expect(storeUploadedPhoto).toHaveBeenCalledWith(shop, clientId, expect.any(Buffer), "image/jpeg");
    const row = await pool.query(`SELECT photo_url FROM public.clients WHERE id = $1`, [clientId]);
    expect(row.rows[0].photo_url).toBe(res.body.photo_url);
  });

  it("POST /api/barbers/:id/photo grava photo_url (e avatar_url) e GET /api/barbers devolve photo_url", async () => {
    const res = await request(app)
      .post(`/api/barbers/${barberId}/photo`)
      .set("Authorization", `Bearer ${token(shop)}`)
      .send({ image_base64: PNG.toString("base64"), content_type: "image/png" });
    expect(res.status).toBe(200);
    const row = await pool.query(`SELECT photo_url, avatar_url FROM public.barbers WHERE id = $1`, [barberId]);
    expect(row.rows[0].photo_url).toBe(res.body.photo_url);
    expect(row.rows[0].avatar_url).toBe(res.body.photo_url);
    const list = await request(app).get("/api/barbers").set("Authorization", `Bearer ${token(shop)}`);
    expect(list.status).toBe(200);
    expect(list.body.find((b: { id: string }) => b.id === barberId)?.photo_url).toBe(res.body.photo_url);
  });

  it("aceita upload maior que o limite padrão de 100kb do JSON (até 5 MB)", async () => {
    const mid = Buffer.concat([JPEG, Buffer.alloc(1024 * 1024, 7)]);
    const res = await request(app)
      .post(`/api/clients/${clientId}/photo`)
      .set("Authorization", `Bearer ${token(shop)}`)
      .send({ image_base64: mid.toString("base64") });
    expect(res.status).toBe(200);
  });

  it("valida formato e tamanho nas rotas", async () => {
    const bad = await request(app)
      .post(`/api/barbers/${barberId}/photo`)
      .set("Authorization", `Bearer ${token(shop)}`)
      .send({ image_base64: GIF.toString("base64") });
    expect(bad.status).toBe(415);
    const big = Buffer.concat([JPEG, Buffer.alloc(MAX_UPLOAD_PHOTO_BYTES, 0)]);
    const tooBig = await request(app)
      .post(`/api/clients/${clientId}/photo`)
      .set("Authorization", `Bearer ${token(shop)}`)
      .send({ image_base64: big.toString("base64") });
    expect(tooBig.status).toBe(413);
    const missing = await request(app)
      .post(`/api/clients/${clientId}/photo`)
      .set("Authorization", `Bearer ${token(shop)}`)
      .send({});
    expect(missing.status).toBe(400);
    expect(storeUploadedPhoto).not.toHaveBeenCalled();
  });

  it("503 quando o armazenamento não está disponível", async () => {
    storeUploadedPhoto.mockResolvedValue(null);
    const res = await request(app)
      .post(`/api/clients/${clientId}/photo`)
      .set("Authorization", `Bearer ${token(shop)}`)
      .send({ image_base64: JPEG.toString("base64") });
    expect(res.status).toBe(503);
  });

  it("DELETE /photo limpa photo_url (atendente pode remover foto de cliente)", async () => {
    await pool.query(
      `UPDATE public.clients SET photo_url = 'https://api.example.com/api/public/client-photos/x' WHERE id = $1`,
      [clientId],
    );
    const res = await request(app)
      .delete(`/api/clients/${clientId}/photo`)
      .set("Authorization", `Bearer ${token(shop, "attendant")}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ photo_url: null });
    const row = await pool.query(`SELECT photo_url FROM public.clients WHERE id = $1`, [clientId]);
    expect(row.rows[0].photo_url).toBeNull();
    expect(deleteStoredPhoto).toHaveBeenCalledWith(shop, clientId);

    await pool.query(`UPDATE public.barbers SET photo_url = 'https://x/y', avatar_url = 'https://x/y' WHERE id = $1`, [barberId]);
    const rb = await request(app).delete(`/api/barbers/${barberId}/photo`).set("Authorization", `Bearer ${token(shop)}`);
    expect(rb.status).toBe(200);
    const brow = await pool.query(`SELECT photo_url, avatar_url FROM public.barbers WHERE id = $1`, [barberId]);
    expect(brow.rows[0]).toEqual({ photo_url: null, avatar_url: null });
  });

  it("atendente não altera foto de barbeiro; outro tenant recebe 404", async () => {
    const forbidden = await request(app)
      .post(`/api/barbers/${barberId}/photo`)
      .set("Authorization", `Bearer ${token(shop, "attendant")}`)
      .send({ image_base64: JPEG.toString("base64") });
    expect(forbidden.status).toBe(403);
    const cross = await request(app)
      .post(`/api/clients/${clientId}/photo`)
      .set("Authorization", `Bearer ${token(otherShop)}`)
      .send({ image_base64: JPEG.toString("base64") });
    expect(cross.status).toBe(404);
    const crossB = await request(app)
      .delete(`/api/barbers/${barberId}/photo`)
      .set("Authorization", `Bearer ${token(otherShop)}`);
    expect(crossB.status).toBe(404);
  });

  it("exige JWT", async () => {
    const res = await request(app).post(`/api/clients/${clientId}/photo`).send({ image_base64: JPEG.toString("base64") });
    expect(res.status).toBe(401);
  });
});

describe("foto do barbeiro via WhatsApp", () => {
  it("sync manual copia para o S3 e salva a URL estável", async () => {
    fetchContactPhotoFromProvider.mockResolvedValue({ ok: true, url: "https://pps.whatsapp.net/b.jpg", provider: "uazapi" });
    const stable = `https://api.example.com/api/public/client-photos/${shop}/${barberId}/sig?v=2`;
    persistClientPhoto.mockResolvedValue(stable);
    const res = await request(app)
      .post(`/api/barbers/${barberId}/sync-photo`)
      .set("Authorization", `Bearer ${token(shop)}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ photo_url: stable });
    expect(fetchContactPhotoFromProvider).toHaveBeenCalledWith(shop, expect.stringContaining("999990000"), { force: true });
    const row = await pool.query(`SELECT photo_url FROM public.barbers WHERE id = $1`, [barberId]);
    expect(row.rows[0].photo_url).toBe(stable);
  });

  it("sync manual: sem WhatsApp conectado 409, sem foto pública 404, sem telefone 400", async () => {
    fetchContactPhotoFromProvider.mockResolvedValue({ ok: false, reason: "not_connected" });
    let res = await request(app).post(`/api/barbers/${barberId}/sync-photo`).set("Authorization", `Bearer ${token(shop)}`);
    expect(res.status).toBe(409);
    fetchContactPhotoFromProvider.mockResolvedValue({ ok: true, url: null, provider: "uazapi" });
    res = await request(app).post(`/api/barbers/${barberId}/sync-photo`).set("Authorization", `Bearer ${token(shop)}`);
    expect(res.status).toBe(404);
    const out = await syncBarberPhotoManual({ id: barberId, barbershop_id: shop, phone: null, photo_url: null });
    expect(out.status).toBe(400);
  });

  it("sync automático preenche quando falta foto e não sobrescreve foto já armazenada", async () => {
    fetchContactPhotoFromProvider.mockResolvedValue({ ok: true, url: "https://pps.whatsapp.net/auto.jpg", provider: "uazapi" });
    const out = await syncBarberPhotoIfMissing(shop, barberId);
    expect(out).toBe("https://pps.whatsapp.net/auto.jpg");
    const row = await pool.query(`SELECT photo_url FROM public.barbers WHERE id = $1`, [barberId]);
    expect(row.rows[0].photo_url).toBe("https://pps.whatsapp.net/auto.jpg");

    const stored = `https://api.example.com/api/public/client-photos/${shop}/${barberId}/sig?v=3`;
    await pool.query(`UPDATE public.barbers SET photo_url = $2 WHERE id = $1`, [barberId, stored]);
    fetchContactPhotoFromProvider.mockClear();
    expect(await syncBarberPhotoIfMissing(shop, barberId)).toBe(stored);
    expect(fetchContactPhotoFromProvider).not.toHaveBeenCalled();
  });

  it("POST /api/barbers aceita photo_url e PATCH atualiza photo_url", async () => {
    const created = await request(app)
      .post("/api/barbers")
      .set("Authorization", `Bearer ${token(shop)}`)
      .send({ name: "Pedro", phone: "45988887777", photo_url: "https://cdn.example.com/p.jpg" });
    expect(created.status).toBe(201);
    expect(created.body.photo_url).toBe("https://cdn.example.com/p.jpg");
    const patched = await request(app)
      .patch(`/api/barbers/${created.body.id}`)
      .set("Authorization", `Bearer ${token(shop)}`)
      .send({ photo_url: null });
    expect(patched.status).toBe(200);
    expect(patched.body.photo_url).toBeNull();
  });
});

describe("fotos nas telas de Inteligência", () => {
  it("GET /api/waitlist traz client_id, client_photo_url e barber_photo_url", async () => {
    await pool.query(`UPDATE public.clients SET photo_url = 'https://foto/cliente.jpg' WHERE id = $1`, [clientId]);
    await pool.query(`UPDATE public.barbers SET photo_url = 'https://foto/barbeiro.jpg' WHERE id = $1`, [barberId]);
    await pool.query(
      `INSERT INTO public.appointment_waitlist (barbershop_id, client_phone, client_name, desired_date, barber_id)
       VALUES ($1, '45988880000', 'Cliente', current_date + 1, $2)`,
      [shop, barberId],
    );
    const res = await request(app).get("/api/waitlist").set("Authorization", `Bearer ${token(shop)}`);
    expect(res.status).toBe(200);
    expect(res.body[0]).toMatchObject({
      client_id: clientId,
      client_photo_url: "https://foto/cliente.jpg",
      barber_photo_url: "https://foto/barbeiro.jpg",
    });
  });

  it("GET /api/intelligence/reactivation/queue traz client_photo_url", async () => {
    await pool.query(`UPDATE public.clients SET photo_url = 'https://foto/cliente.jpg' WHERE id = $1`, [clientId]);
    await pool.query(
      `INSERT INTO public.scheduled_messages (barbershop_id, type, to_phone, payload_json, status, run_after, dedupe_key)
       VALUES ($1, 'reactivation', '5545988880000', $2::jsonb, 'queued', now() + interval '1 day', $3)`,
      [shop, JSON.stringify({ client_id: clientId, reason: "no_visit" }), `reactivation:${clientId}:ln37`],
    );
    const res = await request(app).get("/api/intelligence/reactivation/queue").set("Authorization", `Bearer ${token(shop)}`);
    expect(res.status).toBe(200);
    expect(res.body[0]).toMatchObject({ client_id: clientId, client_photo_url: "https://foto/cliente.jpg" });
  });

  it("GET lembretes (scheduled-messages) traz client_id e client_photo_url", async () => {
    await pool.query(`UPDATE public.clients SET photo_url = 'https://foto/cliente.jpg' WHERE id = $1`, [clientId]);
    await pool.query(
      `INSERT INTO public.scheduled_messages (barbershop_id, type, to_phone, payload_json, status, run_after)
       VALUES ($1, 'reminder_24h', '5545988880000', '{}'::jsonb, 'sent', now())`,
      [shop],
    );
    const res = await request(app)
      .get("/api/integrations/automations/scheduled-messages?type=reminder_24h")
      .set("Authorization", `Bearer ${token(shop)}`);
    expect(res.status).toBe(200);
    expect(res.body[0]).toMatchObject({ client_id: clientId, client_photo_url: "https://foto/cliente.jpg" });
  });
});

import { createHmac, timingSafeEqual } from "node:crypto";
import { config } from "../config.js";
import { assertSafeOutboundUrl } from "../integrations/uazapi/safe-url.js";
import { deleteObject, getObjectWithType, isKnowledgeStorageConfigured, putObject } from "../lib/s3.js";

/**
 * Fotos de perfil de clientes copiadas do WhatsApp.
 *
 * O bucket (KNOWLEDGE_S3_BUCKET) é privado (public access block), então a imagem é servida
 * por uma rota pública do próprio backend: GET /api/public/client-photos/:shop/:client/:sig
 * A assinatura (HMAC) impede adivinhar/enumerar fotos de outros clientes.
 */

export const CLIENT_PHOTO_PREFIX = "client-photos";
const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 8_000;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function clientPhotoKey(barbershopId: string, clientId: string): string {
  return `${CLIENT_PHOTO_PREFIX}/${barbershopId}/${clientId}`;
}

function sign(barbershopId: string, clientId: string): string {
  return createHmac("sha256", config.jwtSecret)
    .update(`client-photo:${barbershopId}:${clientId}`)
    .digest("hex")
    .slice(0, 32);
}

export function verifyClientPhotoSignature(barbershopId: string, clientId: string, sig: string): boolean {
  if (!UUID_RE.test(barbershopId) || !UUID_RE.test(clientId) || !/^[0-9a-f]{32}$/.test(sig)) return false;
  const expected = Buffer.from(sign(barbershopId, clientId));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Origem pública da API, derivada da URL de webhook já configurada na Lambda (sem env nova). */
export function publicApiOrigin(env: Record<string, string | undefined> = process.env): string | null {
  const candidates = [
    env.PUBLIC_API_BASE_URL,
    env.UAZAPI_WEBHOOK_PUBLIC_URL ?? config.uazapiWebhookPublicUrl,
    env.EVOLUTION_WEBHOOK_PUBLIC_URL ?? config.evolutionWebhookPublicUrl,
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    try {
      const u = new URL(raw);
      if (u.protocol === "https:" || u.protocol === "http:") return u.origin;
    } catch {
      /* próxima */
    }
  }
  return null;
}

export function storedClientPhotoPath(barbershopId: string, clientId: string): string {
  return `/api/public/client-photos/${barbershopId}/${clientId}/${sign(barbershopId, clientId)}`;
}

/** true quando a URL salva é a nossa rota do S3 (não expira). */
export function isStoredClientPhotoUrl(url: string | null | undefined): boolean {
  return typeof url === "string" && url.includes("/api/public/client-photos/");
}

/** true quando a URL é um link temporário do CDN do WhatsApp (expira). */
export function isTemporaryWhatsAppPhotoUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const h = new URL(url).hostname.toLowerCase();
    return h.endsWith("whatsapp.net") || h.endsWith("fbcdn.net");
  } catch {
    return false;
  }
}

async function downloadImage(url: string): Promise<{ body: Buffer; contentType: string } | null> {
  const safe = await assertSafeOutboundUrl(url);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
  try {
    const res = await fetch(safe.toString(), { redirect: "follow", signal: controller.signal });
    if (!res.ok) return null;
    const contentType = (res.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
    if (!ALLOWED_TYPES.has(contentType)) return null;
    const len = Number(res.headers.get("content-length") ?? "0");
    if (len > MAX_PHOTO_BYTES) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0 || buf.length > MAX_PHOTO_BYTES) return null;
    return { body: buf, contentType: contentType === "image/jpg" ? "image/jpeg" : contentType };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Baixa a foto do WhatsApp e grava no S3. Retorna a URL pública estável da nossa rota,
 * ou null se o S3/origem pública não estiver disponível ou o download/upload falhar
 * (o chamador cai para a URL original do WhatsApp).
 */
export async function persistClientPhoto(
  barbershopId: string,
  clientId: string,
  sourceUrl: string,
): Promise<string | null> {
  if (!isKnowledgeStorageConfigured()) return null;
  const origin = publicApiOrigin();
  if (!origin) return null;
  try {
    const img = await downloadImage(sourceUrl);
    if (!img) return null;
    await putObject(clientPhotoKey(barbershopId, clientId), img.body, img.contentType);
    return `${origin}${storedClientPhotoPath(barbershopId, clientId)}?v=${Date.now().toString(36)}`;
  } catch (e) {
    console.warn("[client-photo] persist failed:", e instanceof Error ? e.message : e);
    return null;
  }
}

export async function readStoredClientPhoto(
  barbershopId: string,
  clientId: string,
): Promise<{ body: Buffer; contentType: string | null } | null> {
  if (!isKnowledgeStorageConfigured()) return null;
  return getObjectWithType(clientPhotoKey(barbershopId, clientId));
}

/**
 * Grava bytes de imagem já validados (upload manual de cliente ou barbeiro) no mesmo bucket/chave
 * das fotos copiadas do WhatsApp e devolve a URL pública estável da nossa rota.
 * Retorna null quando o S3 ou a origem pública não estão configurados.
 */
export async function storeUploadedPhoto(
  barbershopId: string,
  entityId: string,
  body: Buffer,
  contentType: string,
): Promise<string | null> {
  if (!isKnowledgeStorageConfigured()) return null;
  const origin = publicApiOrigin();
  if (!origin) return null;
  await putObject(clientPhotoKey(barbershopId, entityId), body, contentType);
  return `${origin}${storedClientPhotoPath(barbershopId, entityId)}?v=${Date.now().toString(36)}`;
}

/** Apaga do S3 a foto armazenada (melhor esforço; não lança). */
export async function deleteStoredPhoto(barbershopId: string, entityId: string): Promise<void> {
  if (!isKnowledgeStorageConfigured()) return;
  try {
    await deleteObject(clientPhotoKey(barbershopId, entityId));
  } catch (e) {
    console.warn("[client-photo] delete failed:", e instanceof Error ? e.message : e);
  }
}

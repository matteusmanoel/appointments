import { pool } from "../db.js";
import { config } from "../config.js";
import { brPhoneMatchKeys, phoneForStorage } from "../lib/phone-match.js";
import { loadConnection } from "../integrations/whatsapp/index.js";
import { evolutionInstanceNameFor } from "../integrations/whatsapp/provider-config.js";
import { fetchProfilePictureUrl } from "../integrations/whatsapp/evolution-client.js";
import { fetchUazapiChatAvatar } from "../integrations/uazapi/client.js";
import { decrypt } from "../integrations/encryption.js";
import { isNoopWhatsAppOutbound } from "../integrations/whatsapp/noop-outbound.js";
import type { ConnectionRow } from "../integrations/whatsapp/types.js";
import {
  isStoredClientPhotoUrl,
  isTemporaryWhatsAppPhotoUrl,
  persistClientPhoto,
} from "./client-photo-storage.js";

export const WHATSAPP_NOT_CONNECTED_MESSAGE = "WhatsApp não está conectado.";

export type PhotoFetchResult =
  | { ok: true; url: string | null; provider: string }
  | { ok: false; reason: "not_connected" };

/** Conexão ativa da barbearia, sem fixar provider (produção usa Uazapi). */
async function activeConnection(barbershopId: string): Promise<ConnectionRow | null> {
  const conn = await loadConnection(barbershopId);
  if (!conn || conn.status !== "connected") return null;
  return conn;
}

/**
 * Busca a URL (temporária) da foto de perfil no provider conectado.
 * Lança em erro do provider; devolve not_connected quando não há conexão ativa utilizável.
 */
export async function fetchContactPhotoFromProvider(
  barbershopId: string,
  phone: string,
  opts: { force?: boolean } = {},
): Promise<PhotoFetchResult> {
  const conn = await activeConnection(barbershopId);
  if (!conn) return { ok: false, reason: "not_connected" };

  if (conn.provider === "uazapi") {
    const enc = conn.uazapi_instance_token_encrypted;
    if (!enc || !config.appEncryptionKey) return { ok: false, reason: "not_connected" };
    let token: string;
    try {
      token = decrypt(enc, config.appEncryptionKey);
    } catch {
      // Nunca logar o token nem o conteúdo criptografado.
      console.warn("[client-photo] uazapi token unavailable");
      return { ok: false, reason: "not_connected" };
    }
    const url = await fetchUazapiChatAvatar({ token, number: phone, preview: false, force: opts.force ?? false });
    return { ok: true, url, provider: "uazapi" };
  }

  if (conn.provider === "evolution") {
    const instanceName = evolutionInstanceNameFor(barbershopId, conn.evolution_instance_name);
    if (!instanceName) return { ok: false, reason: "not_connected" };
    const url = await fetchProfilePictureUrl(instanceName, phone);
    return { ok: true, url, provider: "evolution" };
  }

  return { ok: false, reason: "not_connected" };
}

type ClientPhotoRow = { id: string; photo_url: string | null };

async function findClient(barbershopId: string, keys: string[]): Promise<ClientPhotoRow | null> {
  const r = await pool.query<ClientPhotoRow>(
    `SELECT id, photo_url
     FROM public.clients
     WHERE barbershop_id = $1
       AND regexp_replace(phone, '[^0-9]', '', 'g') = ANY($2::text[])
     ORDER BY updated_at DESC
     LIMIT 1`,
    [barbershopId, keys],
  );
  return r.rows[0] ?? null;
}

/** Copia para o S3 quando possível; senão mantém a URL original do provider. */
async function stableUrl(barbershopId: string, clientId: string, sourceUrl: string): Promise<string> {
  const stored = await persistClientPhoto(barbershopId, clientId, sourceUrl);
  return stored ?? sourceUrl;
}

/** Decide se o sync automático deve buscar a foto. */
export function shouldAutoSyncPhoto(photoUrl: string | null | undefined): boolean {
  if (!photoUrl || !photoUrl.trim()) return true;
  // Foto já copiada para o nosso S3, ou foto definida manualmente pelo barbeiro: não mexe.
  if (isStoredClientPhotoUrl(photoUrl)) return false;
  // Link temporário do WhatsApp (salvo antes desta correção ou quando o S3 falhou): tenta copiar de novo.
  return isTemporaryWhatsAppPhotoUrl(photoUrl);
}

// Evita chamar o provider a cada mensagem quando o contato não tem foto pública (ou deu erro).
const RETRY_AFTER_MS = 6 * 60 * 60 * 1000;
const recentMiss = new Map<string, number>();

function missedRecently(key: string): boolean {
  const at = recentMiss.get(key);
  if (at == null) return false;
  if (Date.now() - at > RETRY_AFTER_MS) {
    recentMiss.delete(key);
    return false;
  }
  return true;
}

export function resetPhotoSyncMissCache(): void {
  recentMiss.clear();
}

/**
 * Sync automático: busca a foto do WhatsApp quando o cliente ainda não tem foto
 * (ou só tem link temporário do WhatsApp). Copia para o S3 quando possível. Não lança.
 */
export async function syncClientPhotoIfMissing(barbershopId: string, phone: string): Promise<string | null> {
  try {
    const stored = phoneForStorage(phone);
    if (!stored) return null;
    const keys = brPhoneMatchKeys(stored);
    if (keys.length === 0) return null;

    const client = await findClient(barbershopId, keys);
    if (!client) return null;
    if (!shouldAutoSyncPhoto(client.photo_url)) return client.photo_url;

    const missKey = `${barbershopId}:${client.id}`;
    if (missedRecently(missKey)) return client.photo_url;

    let fetched: PhotoFetchResult;
    try {
      fetched = await fetchContactPhotoFromProvider(barbershopId, stored);
    } catch (e) {
      console.warn("[client-photo] fetch failed:", e instanceof Error ? e.message : e);
      recentMiss.set(missKey, Date.now());
      return client.photo_url;
    }
    if (!fetched.ok || !fetched.url) {
      if (fetched.ok) recentMiss.set(missKey, Date.now());
      return client.photo_url;
    }

    const finalUrl = await stableUrl(barbershopId, client.id, fetched.url);
    if (finalUrl === client.photo_url) return client.photo_url;
    // Se não conseguimos copiar e o cliente já tinha o link temporário, não regrava à toa.
    if (!isStoredClientPhotoUrl(finalUrl) && client.photo_url && isTemporaryWhatsAppPhotoUrl(client.photo_url)) {
      recentMiss.set(missKey, Date.now());
    }

    await pool.query(
      `UPDATE public.clients
       SET photo_url = $3, updated_at = now()
       WHERE id = $2
         AND barbershop_id = $1
         AND (photo_url IS NULL OR photo_url = '' OR photo_url = $4)`,
      [barbershopId, client.id, finalUrl, client.photo_url],
    );
    return finalUrl;
  } catch (e) {
    console.warn("[client-photo] sync failed:", e instanceof Error ? e.message : e);
    return null;
  }
}

export type ManualSyncResult =
  | { status: 200; photo_url: string }
  | { status: 404 | 409 | 502; error: string };

/** Sync manual (botão "Sincronizar foto WA"): sempre busca de novo, inclusive para atualizar foto trocada. */
export async function syncClientPhotoManual(barbershopId: string, phone: string): Promise<ManualSyncResult> {
  const stored = phoneForStorage(phone);
  const keys = brPhoneMatchKeys(stored);

  let fetched: PhotoFetchResult;
  try {
    fetched = await fetchContactPhotoFromProvider(barbershopId, stored, { force: true });
  } catch (e) {
    console.error("contact-photo sync:", e instanceof Error ? e.message : e);
    return { status: 502, error: "Não foi possível buscar a foto no WhatsApp." };
  }
  if (!fetched.ok) return { status: 409, error: WHATSAPP_NOT_CONNECTED_MESSAGE };
  if (!fetched.url) return { status: 404, error: "Este contato não tem foto de perfil pública." };

  const client = keys.length ? await findClient(barbershopId, keys) : null;
  if (!client) return { status: 404, error: "Cliente não encontrado para este telefone." };

  const finalUrl = await stableUrl(barbershopId, client.id, fetched.url);
  const upd = await pool.query<{ photo_url: string }>(
    `UPDATE public.clients
     SET photo_url = $3, updated_at = now()
     WHERE id = $2 AND barbershop_id = $1
     RETURNING photo_url`,
    [barbershopId, client.id, finalUrl],
  );
  if (upd.rows.length === 0) return { status: 404, error: "Cliente não encontrado para este telefone." };
  recentMiss.delete(`${barbershopId}:${client.id}`);
  return { status: 200, photo_url: upd.rows[0]!.photo_url };
}

/** Não bloqueia o turno do WhatsApp. */
export function scheduleClientPhotoSync(barbershopId: string, phone: string): void {
  if (isNoopWhatsAppOutbound()) return;
  void syncClientPhotoIfMissing(barbershopId, phone).catch((e) => {
    console.warn("[client-photo] sync failed:", e instanceof Error ? e.message : e);
  });
}

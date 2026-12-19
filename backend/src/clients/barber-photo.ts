import { pool } from "../db.js";
import { phoneForStorage } from "../lib/phone-match.js";
import { isNoopWhatsAppOutbound } from "../integrations/whatsapp/noop-outbound.js";
import {
  deleteStoredPhoto,
  isStoredClientPhotoUrl,
  persistClientPhoto,
  storeUploadedPhoto,
} from "./client-photo-storage.js";
import {
  WHATSAPP_NOT_CONNECTED_MESSAGE,
  fetchContactPhotoFromProvider,
  shouldAutoSyncPhoto,
  type PhotoFetchResult,
} from "./sync-contact-photo.js";
import { validatePhotoUpload } from "./photo-upload.js";

/**
 * Fotos de barbeiros: mesmo fluxo das fotos de clientes (Uazapi/Evolution + cópia para o S3 privado,
 * servida por GET /api/public/client-photos/:shop/:id/:sig). A chave do S3 usa o id do barbeiro.
 */

export type BarberPhotoRow = {
  id: string;
  barbershop_id: string;
  phone: string | null;
  photo_url: string | null;
};

export async function findBarberInScope(barberId: string, scopeIds: string[]): Promise<BarberPhotoRow | null> {
  const r = await pool.query<BarberPhotoRow>(
    `SELECT id, barbershop_id, phone, photo_url
     FROM public.barbers
     WHERE id = $1 AND barbershop_id = ANY($2::uuid[])`,
    [barberId, scopeIds],
  );
  return r.rows[0] ?? null;
}

async function saveBarberPhoto(barbershopId: string, barberId: string, photoUrl: string | null): Promise<void> {
  await pool.query(
    `UPDATE public.barbers
     SET photo_url = $3, avatar_url = $3, updated_at = now()
     WHERE id = $2 AND barbershop_id = $1`,
    [barbershopId, barberId, photoUrl],
  );
}

export type BarberSyncResult =
  | { status: 200; photo_url: string }
  | { status: 400 | 404 | 409 | 502; error: string };

/** Sync manual (botão "Sincronizar foto do WhatsApp"): sempre busca de novo. */
export async function syncBarberPhotoManual(barber: BarberPhotoRow): Promise<BarberSyncResult> {
  const stored = barber.phone ? phoneForStorage(barber.phone) : "";
  if (!stored) return { status: 400, error: "Barbeiro sem telefone cadastrado." };

  let fetched: PhotoFetchResult;
  try {
    fetched = await fetchContactPhotoFromProvider(barber.barbershop_id, stored, { force: true });
  } catch (e) {
    console.error("barber-photo sync:", e instanceof Error ? e.message : e);
    return { status: 502, error: "Não foi possível buscar a foto no WhatsApp." };
  }
  if (!fetched.ok) return { status: 409, error: WHATSAPP_NOT_CONNECTED_MESSAGE };
  if (!fetched.url) return { status: 404, error: "Este contato não tem foto de perfil pública." };

  const copied = await persistClientPhoto(barber.barbershop_id, barber.id, fetched.url);
  const finalUrl = copied ?? fetched.url;
  await saveBarberPhoto(barber.barbershop_id, barber.id, finalUrl);
  return { status: 200, photo_url: finalUrl };
}

/**
 * Sync automático em segundo plano: só quando o barbeiro ainda não tem foto
 * (ou só tem link temporário do WhatsApp). Nunca sobrescreve foto enviada/copiada. Não lança.
 */
export async function syncBarberPhotoIfMissing(barbershopId: string, barberId: string): Promise<string | null> {
  try {
    const barber = await findBarberInScope(barberId, [barbershopId]);
    if (!barber || !barber.phone) return barber?.photo_url ?? null;
    if (!shouldAutoSyncPhoto(barber.photo_url)) return barber.photo_url;
    const stored = phoneForStorage(barber.phone);
    if (!stored) return barber.photo_url;

    let fetched: PhotoFetchResult;
    try {
      fetched = await fetchContactPhotoFromProvider(barbershopId, stored);
    } catch (e) {
      console.warn("[barber-photo] fetch failed:", e instanceof Error ? e.message : e);
      return barber.photo_url;
    }
    if (!fetched.ok || !fetched.url) return barber.photo_url;

    const copied = await persistClientPhoto(barbershopId, barber.id, fetched.url);
    const finalUrl = copied ?? fetched.url;
    if (finalUrl === barber.photo_url) return barber.photo_url;
    await pool.query(
      `UPDATE public.barbers
       SET photo_url = $3, avatar_url = $3, updated_at = now()
       WHERE id = $2 AND barbershop_id = $1
         AND (photo_url IS NULL OR photo_url = '' OR photo_url = $4)`,
      [barbershopId, barber.id, finalUrl, barber.photo_url],
    );
    return finalUrl;
  } catch (e) {
    console.warn("[barber-photo] sync failed:", e instanceof Error ? e.message : e);
    return null;
  }
}

export function scheduleBarberPhotoSync(barbershopId: string, barberId: string): void {
  if (isNoopWhatsAppOutbound()) return;
  void syncBarberPhotoIfMissing(barbershopId, barberId).catch((e) => {
    console.warn("[barber-photo] sync failed:", e instanceof Error ? e.message : e);
  });
}

export type PhotoMutationResult =
  | { status: 200; photo_url: string | null }
  | { status: 400 | 413 | 415 | 503; error: string };

type Entity = "clients" | "barbers";

/** Upload manual: valida, grava no S3 e atualiza photo_url. */
export async function uploadEntityPhoto(
  entity: Entity,
  barbershopId: string,
  entityId: string,
  body: unknown,
): Promise<PhotoMutationResult> {
  const v = validatePhotoUpload(body);
  if (!v.ok) return { status: v.status, error: v.error };
  let url: string | null;
  try {
    url = await storeUploadedPhoto(barbershopId, entityId, v.body, v.contentType);
  } catch (e) {
    console.error("[photo-upload] store failed:", e instanceof Error ? e.message : e);
    return { status: 503, error: "Não foi possível salvar a foto agora. Tente de novo." };
  }
  if (!url) return { status: 503, error: "Armazenamento de fotos indisponível." };
  if (entity === "barbers") {
    await saveBarberPhoto(barbershopId, entityId, url);
  } else {
    await pool.query(
      `UPDATE public.clients SET photo_url = $3, updated_at = now() WHERE id = $2 AND barbershop_id = $1`,
      [barbershopId, entityId, url],
    );
  }
  return { status: 200, photo_url: url };
}

/** Remove a foto (photo_url = null) e apaga o objeto do S3 quando era nosso. */
export async function clearEntityPhoto(
  entity: Entity,
  barbershopId: string,
  entityId: string,
  currentPhotoUrl: string | null,
): Promise<void> {
  if (entity === "barbers") {
    await saveBarberPhoto(barbershopId, entityId, null);
  } else {
    await pool.query(
      `UPDATE public.clients SET photo_url = NULL, updated_at = now() WHERE id = $2 AND barbershop_id = $1`,
      [barbershopId, entityId],
    );
  }
  if (isStoredClientPhotoUrl(currentPhotoUrl)) await deleteStoredPhoto(barbershopId, entityId);
}

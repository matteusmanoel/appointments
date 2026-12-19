import { z } from "zod";

/**
 * Upload manual de foto (cliente ou barbeiro) via JSON:
 *   { "image_base64": "<base64>", "content_type"?: "image/jpeg" }
 *   { "image_base64": "data:image/png;base64,<base64>" }
 * Aceita JPEG, PNG e WebP até 5 MB (bytes decodificados). O tipo real é conferido pelos magic bytes.
 */

export const MAX_UPLOAD_PHOTO_BYTES = 5 * 1024 * 1024;
/** Limite do body JSON da rota de upload (base64 cresce ~33%). */
export const PHOTO_UPLOAD_JSON_LIMIT = "8mb";

export const ALLOWED_UPLOAD_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type UploadImageType = (typeof ALLOWED_UPLOAD_TYPES)[number];

const bodySchema = z.object({
  image_base64: z.string().min(1),
  content_type: z.string().max(100).optional(),
});

export type PhotoUploadValidation =
  | { ok: true; body: Buffer; contentType: UploadImageType }
  | { ok: false; status: 400 | 413 | 415; error: string };

function normalizeType(t: string | undefined | null): string | null {
  if (!t) return null;
  const v = t.split(";")[0]!.trim().toLowerCase();
  return v === "image/jpg" ? "image/jpeg" : v;
}

/** Tipo real da imagem pelos magic bytes, ou null se não for JPEG/PNG/WebP. */
export function sniffImageType(buf: Buffer): UploadImageType | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) {
    return "image/png";
  }
  if (
    buf.length >= 12 &&
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

export function validatePhotoUpload(body: unknown): PhotoUploadValidation {
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return { ok: false, status: 400, error: "Envie a imagem em image_base64." };
  }
  let raw = parsed.data.image_base64.trim();
  let declared = normalizeType(parsed.data.content_type);

  const dataUrl = /^data:([^;,]*)((?:;[^,]*)?);base64,(.*)$/is.exec(raw);
  if (dataUrl) {
    declared = declared ?? normalizeType(dataUrl[1]);
    raw = dataUrl[3] ?? "";
  } else if (/^data:/i.test(raw)) {
    return { ok: false, status: 400, error: "Imagem inválida." };
  }

  if (declared && !(ALLOWED_UPLOAD_TYPES as readonly string[]).includes(declared)) {
    return { ok: false, status: 415, error: "Formato não suportado. Use JPEG, PNG ou WebP." };
  }

  const b64 = raw.replace(/\s+/g, "");
  if (!b64 || !/^[A-Za-z0-9+/_-]*={0,2}$/.test(b64)) {
    return { ok: false, status: 400, error: "Imagem inválida." };
  }
  // Checagem de tamanho antes de decodificar (evita alocar buffers enormes).
  const approxBytes = Math.floor((b64.replace(/=+$/, "").length * 3) / 4);
  if (approxBytes > MAX_UPLOAD_PHOTO_BYTES) {
    return { ok: false, status: 413, error: "A imagem deve ter no máximo 5 MB." };
  }
  const buf = Buffer.from(b64.replace(/-/g, "+").replace(/_/g, "/"), "base64");
  if (buf.length === 0) {
    return { ok: false, status: 400, error: "Imagem inválida." };
  }
  if (buf.length > MAX_UPLOAD_PHOTO_BYTES) {
    return { ok: false, status: 413, error: "A imagem deve ter no máximo 5 MB." };
  }
  const actual = sniffImageType(buf);
  if (!actual) {
    return { ok: false, status: 415, error: "Formato não suportado. Use JPEG, PNG ou WebP." };
  }
  return { ok: true, body: buf, contentType: actual };
}

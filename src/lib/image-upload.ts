/**
 * Preparação de fotos (clientes e barbeiros) antes do upload.
 *
 * O backend recebe JSON com base64 atrás do API Gateway (limite de 6 MB por requisição).
 * Por isso toda imagem passa por <canvas>: redimensiona para no máximo 800×800,
 * recomprime em JPEG/WebP (~0.82) e garante < 2 MB antes de virar base64.
 */

export const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type AcceptedImageType = (typeof ACCEPTED_IMAGE_TYPES)[number];

/** Valor pronto para `<input type="file" accept=...>`. */
export const IMAGE_ACCEPT_ATTR = ACCEPTED_IMAGE_TYPES.join(",");

export const MAX_IMAGE_DIMENSION = 800;
export const DEFAULT_IMAGE_QUALITY = 0.82;
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
/** Arquivo original acima disso nem tentamos abrir (evita travar o celular). */
export const MAX_SOURCE_BYTES = 25 * 1024 * 1024;

export class ImageUploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImageUploadError";
  }
}

export type PreparedImage = {
  /** Base64 puro (sem prefixo data:). */
  base64: string;
  contentType: "image/jpeg" | "image/webp";
  /** Tamanho em bytes do binário comprimido. */
  bytes: number;
  width: number;
  height: number;
};

export function isAcceptedImageType(type: string | undefined | null): type is AcceptedImageType {
  return !!type && (ACCEPTED_IMAGE_TYPES as readonly string[]).includes(type);
}

/** Valida tipo e tamanho do arquivo escolhido. Lança ImageUploadError com mensagem em PT-BR. */
export function validateImageFile(file: File): void {
  if (!isAcceptedImageType(file.type)) {
    throw new ImageUploadError("Formato não suportado. Use uma foto JPG, PNG ou WebP.");
  }
  if (file.size > MAX_SOURCE_BYTES) {
    throw new ImageUploadError("Foto muito grande. Escolha uma imagem com até 25 MB.");
  }
}

/** Dimensões finais mantendo proporção, sem ampliar imagens menores que o limite. */
export function fitWithin(width: number, height: number, max = MAX_IMAGE_DIMENSION): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: max, height: max };
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Bytes reais representados por uma string base64. */
export function base64ByteLength(base64: string): number {
  const clean = base64.replace(/^data:[^,]*,/, "");
  const padding = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
  return Math.floor((clean.length * 3) / 4) - padding;
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new ImageUploadError("Não foi possível ler esta imagem. Tente outra foto."));
    };
    img.src = url;
  });
}

function canvasToDataUrl(canvas: HTMLCanvasElement, type: string, quality: number): string {
  return canvas.toDataURL(type, quality);
}

/**
 * Comprime e redimensiona a foto via canvas. Tenta JPEG (fundo branco p/ PNG transparente);
 * se ainda passar de 2 MB, reduz qualidade e depois dimensão até caber.
 */
export async function prepareImageForUpload(
  file: File,
  opts: { maxDimension?: number; quality?: number; maxBytes?: number } = {},
): Promise<PreparedImage> {
  validateImageFile(file);
  const maxDimension = opts.maxDimension ?? MAX_IMAGE_DIMENSION;
  const maxBytes = opts.maxBytes ?? MAX_UPLOAD_BYTES;
  let quality = opts.quality ?? DEFAULT_IMAGE_QUALITY;

  const img = await loadImage(file);
  let { width, height } = fitWithin(img.naturalWidth || img.width, img.naturalHeight || img.height, maxDimension);

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new ImageUploadError("Seu navegador não conseguiu processar a foto. Tente outro navegador.");

  for (let attempt = 0; attempt < 8; attempt++) {
    canvas.width = width;
    canvas.height = height;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const dataUrl = canvasToDataUrl(canvas, "image/jpeg", quality);
    const contentType: PreparedImage["contentType"] = dataUrl.startsWith("data:image/webp") ? "image/webp" : "image/jpeg";
    const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
    const bytes = base64ByteLength(base64);
    if (base64 && bytes > 0 && bytes < maxBytes) {
      return { base64, contentType, bytes, width, height };
    }
    if (quality > 0.55) quality = Math.max(0.55, quality - 0.12);
    else {
      width = Math.max(1, Math.round(width * 0.8));
      height = Math.max(1, Math.round(height * 0.8));
    }
  }
  throw new ImageUploadError("Não foi possível reduzir a foto para menos de 2 MB. Tente outra imagem.");
}

/** Mensagens claras para falhas do upload/sync de foto. */
export function photoErrorMessage(e: unknown, fallback = "Não foi possível atualizar a foto."): string {
  if (e instanceof ImageUploadError) return e.message;
  const status = (e as { status?: number } | null)?.status;
  if (status === 413) return "Foto muito grande. Tente uma imagem menor.";
  if (status === 415 || status === 400) {
    return e instanceof Error && e.message ? e.message : "Formato de imagem inválido. Use JPG, PNG ou WebP.";
  }
  return e instanceof Error && e.message ? e.message : fallback;
}

/** Mensagens para POST /api/barbers/:id/sync-photo. */
export function syncPhotoErrorMessage(e: unknown): string {
  const status = (e as { status?: number } | null)?.status;
  switch (status) {
    case 400:
      return "Cadastre um telefone válido para o barbeiro antes de sincronizar.";
    case 404:
      return "Não encontramos foto de perfil no WhatsApp deste número.";
    case 409:
      return "Conecte o WhatsApp da barbearia para sincronizar fotos.";
    case 502:
      return "O WhatsApp não respondeu agora. Tente de novo em instantes.";
    default:
      return e instanceof Error && e.message ? e.message : "Não foi possível sincronizar a foto do WhatsApp.";
  }
}

import OpenAI from "openai";
import { toFile } from "openai";
import { config } from "../config.js";
import { getBase64FromMediaMessage } from "../integrations/whatsapp/evolution-client.js";
import type { WhatsAppProviderName } from "../integrations/whatsapp/types.js";

export const AUDIO_FAIL_REPLY = "Não consegui ouvir o áudio — pode escrever?";

export type TranscribeInboundAudioResult = { ok: true; text: string } | { ok: false; error: string };

export type InboundAudioMedia = { base64: string; mimetype?: string };

/** Uazapi: baixa pela instância da barbearia (token fica no módulo do WhatsApp). */
async function fetchUazapiAudio(barbershopId: string, messageIds: string[]): Promise<InboundAudioMedia> {
  const { downloadUazapiInboundAudio } = await import("../integrations/whatsapp/index.js");
  return downloadUazapiInboundAudio(barbershopId, messageIds);
}

function extensionFor(mime: string): string {
  if (mime.includes("mpeg") || mime.includes("mp3")) return "mp3";
  if (mime.includes("mp4") || mime.includes("m4a") || mime.includes("aac")) return "mp4";
  if (mime.includes("wav")) return "wav";
  if (mime.includes("webm")) return "webm";
  return "ogg";
}

export async function transcribeInboundAudio(params: {
  /** Who delivered the audio. Defaults to Evolution (legacy callers). */
  provider?: WhatsAppProviderName;
  instanceName: string;
  providerEventId: string;
  /** Uazapi: shop that owns the instance (to load its token). */
  barbershopId?: string;
  /** Uazapi: ids to try on /message/download (messageid and/or owner-prefixed id). */
  mediaMessageIds?: string[];
  openai?: OpenAI;
  fetchMedia?: (instanceName: string, providerEventId: string) => Promise<InboundAudioMedia>;
  transcribe?: (file: File) => Promise<string>;
}): Promise<TranscribeInboundAudioResult> {
  try {
    const provider = params.provider ?? "evolution";
    let fetchMedia = params.fetchMedia;
    if (!fetchMedia) {
      if (provider === "uazapi") {
        const barbershopId = params.barbershopId;
        if (!barbershopId) return { ok: false, error: "uazapi_missing_barbershop" };
        const ids = params.mediaMessageIds?.length ? params.mediaMessageIds : [params.providerEventId];
        fetchMedia = () => fetchUazapiAudio(barbershopId, ids);
      } else {
        fetchMedia = getBase64FromMediaMessage;
      }
    }
    const media = await fetchMedia(params.instanceName, params.providerEventId);
    const buf = Buffer.from(media.base64 ?? "", "base64");
    if (!buf.length) return { ok: false, error: "empty_audio" };
    const mime = (media.mimetype ?? "audio/ogg").split(";")[0] || "audio/ogg";
    const file = await toFile(buf, `inbound.${extensionFor(mime)}`, { type: mime });
    if (params.transcribe) {
      const text = (await params.transcribe(file)).trim();
      return text ? { ok: true, text } : { ok: false, error: "empty_transcript" };
    }
    const openai = params.openai ?? (config.openaiApiKey ? new OpenAI({ apiKey: config.openaiApiKey }) : null);
    if (!openai) return { ok: false, error: "openai_missing" };
    const out = await openai.audio.transcriptions.create({
      file,
      model: "whisper-1",
      language: "pt",
    });
    const text = (out.text ?? "").trim();
    return text ? { ok: true, text } : { ok: false, error: "empty_transcript" };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "transcribe_failed" };
  }
}

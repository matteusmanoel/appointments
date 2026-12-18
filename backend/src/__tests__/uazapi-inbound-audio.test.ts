import { describe, expect, it, vi } from "vitest";
import { isUazapiAudioMessage, parseUazapiInbound, redactWebhookSecrets } from "../routes/webhooks.js";
import { handleInboundAudio } from "../integrations/whatsapp/inbound.js";
import { AUDIO_FAIL_REPLY, transcribeInboundAudio } from "../ai/transcribe-inbound-audio.js";
import { downloadInboundAudio } from "../integrations/uazapi/client.js";
import type { WhatsAppSession } from "../integrations/whatsapp/types.js";

const FAKE_TOKEN = "tok-secret-should-never-leak";

/** Formato do webhook Uazapi v2 para PTT (nota de voz) recebida. */
function uazapiAudioWebhook(overrides: Record<string, unknown> = {}) {
  return {
    EventType: "messages",
    BaseUrl: "https://navalhia.uazapi.com",
    instanceName: "navalhia-abc123",
    owner: "554588230845",
    token: FAKE_TOKEN,
    chat: { wa_chatid: "5545999887766@s.whatsapp.net", wa_isGroup: false },
    message: {
      chatid: "5545999887766@s.whatsapp.net",
      content: { URL: "https://mmg.whatsapp.net/v/x.enc", mimetype: "audio/ogg; codecs=opus", seconds: 5, PTT: true },
      fromMe: false,
      id: "554588230845:3EB0A1B2C3D4E5F6",
      isGroup: false,
      mediaType: "ptt",
      messageType: "AudioMessage",
      messageid: "3EB0A1B2C3D4E5F6",
      sender: "5545999887766@s.whatsapp.net",
      senderName: "Cliente",
      text: "",
      type: "media",
      ...overrides,
    },
  };
}

describe("parseUazapiInbound — áudio (bug 18/12: áudio ignorado em silêncio)", () => {
  it("reconhece PTT da Uazapi como mediaKind audio e extrai telefone e ids", () => {
    const r = parseUazapiInbound(uazapiAudioWebhook());
    expect(r.skip).toBe(false);
    expect(r.fromMe).toBe(false);
    expect(r.mediaKind).toBe("audio");
    expect(r.fromPhone).toBe("5545999887766");
    expect(r.instanceKey).toBe("navalhia-abc123");
    expect(r.providerEventId).toBe("554588230845:3EB0A1B2C3D4E5F6");
    expect(r.mediaMessageIds?.[0]).toBe("3EB0A1B2C3D4E5F6");
    expect(r.mediaMessageIds).toContain("554588230845:3EB0A1B2C3D4E5F6");
    expect(r.text).toBeNull();
  });

  it("detecta as variações do contrato (type audio/ptt, content.audioMessage)", () => {
    expect(isUazapiAudioMessage({ type: "audio" })).toBe(true);
    expect(isUazapiAudioMessage({ type: "ptt" })).toBe(true);
    expect(isUazapiAudioMessage({ type: "media", mediaType: "audio" })).toBe(true);
    expect(isUazapiAudioMessage({ messageType: "pttMessage" })).toBe(true);
    expect(isUazapiAudioMessage({ content: { audioMessage: {} } })).toBe(true);
    expect(isUazapiAudioMessage({ type: "media", mediaType: "image", messageType: "ImageMessage" })).toBe(false);
    expect(isUazapiAudioMessage({ type: "text", messageType: "ExtendedTextMessage" })).toBe(false);
  });

  it("texto continua igual", () => {
    const r = parseUazapiInbound(
      uazapiAudioWebhook({ type: "text", messageType: "ExtendedTextMessage", mediaType: "", content: "oi", text: "oi" }),
    );
    expect(r.skip).toBe(false);
    expect(r.mediaKind).toBeUndefined();
    expect(r.text).toBe("oi");
  });

  it("ignora áudio fromMe e áudio de grupo", () => {
    expect(parseUazapiInbound(uazapiAudioWebhook({ fromMe: true })).skip).toBe(true);
    const group = parseUazapiInbound(
      uazapiAudioWebhook({ isGroup: true, chatid: "120363000000@g.us", sender: "5545999887766@s.whatsapp.net" }),
    );
    expect(group.skip).toBe(true);
    expect(group.mediaKind).toBeUndefined();
  });

  it("imagem continua sendo ignorada", () => {
    const r = parseUazapiInbound(uazapiAudioWebhook({ messageType: "ImageMessage", mediaType: "image", content: {} }));
    expect(r.skip).toBe(true);
  });

  it("redactWebhookSecrets remove o token da instância do payload gravado", () => {
    const safe = redactWebhookSecrets(uazapiAudioWebhook());
    expect(JSON.stringify(safe)).not.toContain(FAKE_TOKEN);
    expect((safe as { message: { messageid: string } }).message.messageid).toBe("3EB0A1B2C3D4E5F6");
  });
});

describe("handleInboundAudio com provider uazapi", () => {
  const params = {
    provider: "uazapi" as const,
    barbershopId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    instanceKey: "navalhia-abc123",
    fromPhone: "5545999887766",
    providerEventId: "554588230845:3EB0A1B2C3D4E5F6",
    mediaMessageIds: ["3EB0A1B2C3D4E5F6", "554588230845:3EB0A1B2C3D4E5F6"],
    payload: { EventType: "messages" },
    logPrefix: "test",
  };

  it("baixa, transcreve e enfileira o texto com provider uazapi", async () => {
    const fetchMedia = vi.fn(async () => ({ base64: Buffer.from("mp3-bytes").toString("base64"), mimetype: "audio/mpeg" }));
    const whisper = vi.fn(async (file: File) => {
      expect(file.name).toBe("inbound.mp3");
      return "quero agendar um corte e barba amanhã às 10";
    });
    const transcribe = vi.fn((p: Parameters<typeof transcribeInboundAudio>[0]) =>
      transcribeInboundAudio({ ...p, fetchMedia, transcribe: whisper }),
    );
    const enqueue = vi.fn(async () => {});
    const sendText = vi.fn();
    await handleInboundAudio(params, {
      transcribe,
      enqueue,
      getSession: async () => ({ sendText }) as unknown as WhatsAppSession,
    });
    expect(transcribe).toHaveBeenCalledWith(
      expect.objectContaining({ provider: "uazapi", mediaMessageIds: params.mediaMessageIds, barbershopId: params.barbershopId }),
    );
    expect(fetchMedia).toHaveBeenCalledTimes(1);
    expect(enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "uazapi",
        text: "quero agendar um corte e barba amanhã às 10",
        providerEventId: params.providerEventId,
        fromPhone: params.fromPhone,
        eventLabel: "audio_transcript",
      }),
    );
    expect(sendText).not.toHaveBeenCalled();
  });

  it("falha na transcrição responde AUDIO_FAIL_REPLY pela sessão da Uazapi", async () => {
    const enqueue = vi.fn(async () => {});
    const sendText = vi.fn(async () => ({ providerMessageId: "x" }));
    const getSession = vi.fn(async () => ({ sendText }) as unknown as WhatsAppSession);
    await handleInboundAudio(params, {
      transcribe: async () => ({ ok: false, error: "Uazapi message/download falhou. HTTP 500." }),
      enqueue,
      getSession,
    });
    expect(enqueue).not.toHaveBeenCalled();
    expect(getSession).toHaveBeenCalledWith(params.barbershopId, "uazapi");
    expect(sendText).toHaveBeenCalledWith(params.fromPhone, AUDIO_FAIL_REPLY);
  });

  it("transcribeInboundAudio uazapi sem barbershopId falha de forma honesta", async () => {
    const r = await transcribeInboundAudio({ provider: "uazapi", instanceName: "x", providerEventId: "y" });
    expect(r.ok).toBe(false);
  });
});

describe("downloadInboundAudio (Uazapi /message/download)", () => {
  const lookup = async () => ["93.184.216.34"];
  const baseUrl = "https://api.uazapi.test";

  function jsonRes(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }

  it("prefere fileURL, sem enviar o token para o host do arquivo", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      if (String(url).endsWith("/message/download")) {
        expect(JSON.parse(String(init?.body))).toEqual({ id: "WAID1", generate_mp3: true, return_base64: false });
        return jsonRes({ fileURL: "https://files.uazapi.test/a/audio.mp3", mimetype: "audio/mpeg" });
      }
      return new Response(Buffer.from("mp3-bytes"), { status: 200 });
    }) as unknown as typeof fetch;
    const out = await downloadInboundAudio({ token: FAKE_TOKEN, messageIds: ["WAID1"], baseUrl, fetchImpl, lookup });
    expect(Buffer.from(out.base64, "base64").toString()).toBe("mp3-bytes");
    expect(out.mimetype).toBe("audio/mpeg");
    const fileCall = calls.find((c) => c.url.startsWith("https://files.uazapi.test"));
    expect(JSON.stringify(fileCall?.init?.headers ?? {})).not.toContain(FAKE_TOKEN);
    const apiCall = calls.find((c) => c.url.endsWith("/message/download"));
    expect((apiCall?.init?.headers as Record<string, string>).token).toBe(FAKE_TOKEN);
  });

  it("cai para base64 quando não há fileURL e tenta o próximo id quando o primeiro falha", async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { id: string; return_base64: boolean };
      if (body.id === "BAD") return new Response("nope", { status: 404 });
      if (!body.return_base64) return jsonRes({});
      return jsonRes({ base64Data: Buffer.from("ogg").toString("base64"), mimetype: "audio/ogg" });
    }) as unknown as typeof fetch;
    const out = await downloadInboundAudio({ token: FAKE_TOKEN, messageIds: ["BAD", "GOOD"], baseUrl, fetchImpl, lookup });
    expect(Buffer.from(out.base64, "base64").toString()).toBe("ogg");
    expect(out.mimetype).toBe("audio/ogg");
  });

  it("recusa arquivo acima do limite e o erro não contém o token", async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request) => {
      if (String(url).endsWith("/message/download")) return jsonRes({ fileURL: "https://files.uazapi.test/big.mp3" });
      return new Response(Buffer.alloc(64), { status: 200 });
    }) as unknown as typeof fetch;
    const err = await downloadInboundAudio({ token: FAKE_TOKEN, messageIds: ["X"], baseUrl, fetchImpl, lookup, maxBytes: 16 }).catch(
      (e: Error) => e,
    );
    expect(err).toBeInstanceOf(Error);
    expect(String((err as Error).message)).not.toContain(FAKE_TOKEN);
  });
});

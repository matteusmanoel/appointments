import { getWebhookSecret, withWebhookToken } from "../whatsapp/webhook-auth.js";
import { assertSafeOutboundUrl, type HostLookup } from "./safe-url.js";

const optional = (key: string, def: string): string => process.env[key] ?? def;

const UAZAPI_REQUEST_TIMEOUT_MS = 25_000;

export type UazapiHttpOpts = {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  /** Só o comando local, com --allow-http. A API em produção fica em https público. */
  allowLocal?: boolean;
  lookup?: HostLookup;
};

function uazapiHttpError(what: string, status: number): Error {
  return new Error(`Uazapi ${what} falhou. HTTP ${status}.`);
}

async function discardBody(res: Response): Promise<void> {
  try {
    await res.body?.cancel();
  } catch {
    /* o corpo não entra em erro nem em log */
  }
}

function urlWithoutSecrets(raw: string): string {
  try {
    const u = new URL(raw);
    u.username = "";
    u.password = "";
    u.search = "";
    u.hash = "";
    return u.toString().replace(/\/$/, "");
  } catch {
    return "a URL pública do webhook";
  }
}

function getBaseUrl(opts?: UazapiHttpOpts): string {
  const base = (opts?.baseUrl ?? optional("UAZAPI_BASE_URL", "")).replace(/\/$/, "");
  if (!base) throw new Error("UAZAPI_BASE_URL is required for Uazapi client");
  return base;
}

/** Verifica se o servidor Uazapi está acessível (qualquer resposta HTTP = alcançável). */
export async function pingUazapi(): Promise<{ ok: boolean; status?: number; error?: string }> {
  try {
    const base = getBaseUrl();
    const res = await fetchWithTimeout(`${base}/instance/status`, {
      method: "GET",
      headers: { token: "ping" },
      timeoutMs: 8000,
    });
    return { ok: true, status: res.status };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, error: msg };
  }
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit & {
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
    allowLocal?: boolean;
    lookup?: HostLookup;
  } = {},
): Promise<Response> {
  const { timeoutMs = UAZAPI_REQUEST_TIMEOUT_MS, fetchImpl, allowLocal, lookup, ...fetchOptions } = options;
  const safe = await assertSafeOutboundUrl(url, { allowLocal, lookup });
  const doFetch = fetchImpl ?? fetch;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await doFetch(safe.toString(), {
      ...fetchOptions,
      redirect: "manual",
      signal: controller.signal,
    });
    if (res.status >= 300 && res.status < 400) {
      await discardBody(res);
      throw new Error(`Uazapi recusou o redirect. HTTP ${res.status}.`);
    }
    return res;
  } catch (e) {
    if (e instanceof Error && e.message.startsWith("Uazapi ")) throw e;
    if ((e as Error).name === "AbortError") {
      throw new Error(`Uazapi não respondeu a tempo (${timeoutMs / 1000}s). Verifique UAZAPI_BASE_URL e a rede.`);
    }
    throw new Error("Uazapi não respondeu. Verifique UAZAPI_BASE_URL e a rede.");
  } finally {
    clearTimeout(timeout);
  }
}

export type CreateInstanceResult = {
  token: string;
  name?: string;
  [k: string]: unknown;
};

export async function adminCreateInstance(params: {
  name: string;
  adminField01?: string;
  adminField02?: string;
}): Promise<CreateInstanceResult> {
  const base = getBaseUrl();
  const adminToken = optional("UAZAPI_ADMIN_TOKEN", "");
  if (!adminToken) throw new Error("UAZAPI_ADMIN_TOKEN is required to create instance");

  const res = await fetchWithTimeout(`${base}/instance/init`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      admintoken: adminToken,
    },
    body: JSON.stringify({
      name: params.name,
      adminField01: params.adminField01,
      adminField02: params.adminField02,
    }),
  });

  if (!res.ok) {
    await discardBody(res);
    throw uazapiHttpError("instance/init", res.status);
  }

  const data = (await res.json()) as CreateInstanceResult;
  if (!data.token) throw new Error("Uazapi instance/init did not return token");
  return data;
}

export async function instanceConnect(params: { token: string; phone?: string }): Promise<unknown> {
  const base = getBaseUrl();
  const res = await fetchWithTimeout(`${base}/instance/connect`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      token: params.token,
    },
    body: JSON.stringify(params.phone ? { phone: params.phone } : {}),
  });

  if (!res.ok) {
    await discardBody(res);
    throw uazapiHttpError("instance/connect", res.status);
  }

  return res.json();
}

export type InstanceStatusResult = {
  state?: string;
  // Algumas instalações retornam `status` como string, outras como objeto
  // ex.: { connected: false, jid: null, loggedIn: false }.
  status?: unknown;
  // uazapiGO v2 costuma retornar os dados úteis dentro de `instance`
  instance?: {
    status?: string; // "connecting" | "connected" | "disconnected"
    paircode?: string;
    qrcode?: string; // normalmente já vem como data URL: data:image/png;base64,...
    [k: string]: unknown;
  };
  qr?: string;
  pairingCode?: string;
  [k: string]: unknown;
};

export async function instanceStatus(token: string, opts?: UazapiHttpOpts): Promise<InstanceStatusResult> {
  const base = getBaseUrl(opts);
  const res = await fetchWithTimeout(`${base}/instance/status`, {
    method: "GET",
    headers: { token },
    fetchImpl: opts?.fetchImpl,
    allowLocal: opts?.allowLocal,
    lookup: opts?.lookup,
  });

  if (!res.ok) {
    await discardBody(res);
    throw uazapiHttpError("instance/status", res.status);
  }

  return res.json() as Promise<InstanceStatusResult>;
}

export async function sendText(params: {
  token: string;
  number: string;
  text: string;
}): Promise<unknown> {
  const base = getBaseUrl();
  const normalized = params.number.replace(/\D/g, "");
  const res = await fetchWithTimeout(`${base}/send/text`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      token: params.token,
    },
    body: JSON.stringify({ number: normalized, text: params.text }),
  });

  if (!res.ok) {
    await discardBody(res);
    throw uazapiHttpError("send/text", res.status);
  }

  return res.json();
}

/** Envia mensagem de localização (mapa) — POST /send/location (uazapiGO V2). */
export async function sendLocation(params: {
  token: string;
  number: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
}): Promise<unknown> {
  const base = getBaseUrl();
  const normalized = params.number.replace(/\D/g, "");
  const res = await fetchWithTimeout(`${base}/send/location`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      token: params.token,
    },
    body: JSON.stringify({
      number: normalized,
      name: params.name,
      address: params.address,
      latitude: params.latitude,
      longitude: params.longitude,
    }),
  });

  if (!res.ok) {
    await discardBody(res);
    throw uazapiHttpError("send/location", res.status);
  }

  return res.json();
}

/**
 * Set webhook URL for the instance.
 * A API Uazapi (ex.: severo.uazapi.com) pode usar path/método diferentes conforme a instalação.
 * Tentamos várias combinações; se todas retornarem 405, falhamos com mensagem clara.
 */
export async function setWebhook(params: { token: string; url: string } & UazapiHttpOpts): Promise<unknown> {
  const base = getBaseUrl(params);
  // A documentação do POST /webhook não tem campo de cabeçalho na entrega. O segredo vai na query.
  await assertSafeOutboundUrl(params.url, { httpsOnly: true, lookup: params.lookup });
  const url = withWebhookToken(params.url.replace(/\/$/, ""), getWebhookSecret("uazapi"));
  const body = JSON.stringify({
    enabled: true,
    url,
    events: ["messages", "messages_update", "connection"],
    excludeMessages: ["wasSentByApi"],
  });
  const token = params.token;

  const attempts: { method: string; path: string; headers: Record<string, string>; body: string }[] = [
    { method: "POST", path: "/webhook", headers: { "Content-Type": "application/json", token }, body },
    { method: "PUT", path: "/webhook/set", headers: { "Content-Type": "application/json", token }, body },
    { method: "POST", path: "/webhook/set", headers: { "Content-Type": "application/json", token }, body },
    { method: "PATCH", path: "/webhook/set", headers: { "Content-Type": "application/json", token }, body },
    { method: "PUT", path: "/webhook", headers: { "Content-Type": "application/json", token }, body },
    { method: "POST", path: "/instance/webhook", headers: { "Content-Type": "application/json", token }, body },
    { method: "PUT", path: "/instance/webhook", headers: { "Content-Type": "application/json", token }, body },
    { method: "POST", path: "/instance/webhook/set", headers: { "Content-Type": "application/json", token }, body },
  ];

  for (const { method, path, headers, body: b } of attempts) {
    const res = await fetchWithTimeout(`${base}${path}`, {
      method: method as "GET" | "POST" | "PUT" | "PATCH",
      headers,
      body: b,
      fetchImpl: params.fetchImpl,
      allowLocal: params.allowLocal,
      lookup: params.lookup,
    });
    if (res.ok) {
      return res.json().catch(() => ({}));
    }
    await discardBody(res);
    if (res.status !== 405) throw uazapiHttpError("webhook", res.status);
  }

  throw new Error(
    "Uazapi retornou 405 (Method Not Allowed) em todos os endpoints de webhook testados. " +
      "Configure o webhook manualmente no painel da Uazapi para esta instância, " +
      "apontando para: " +
      urlWithoutSecrets(params.url),
  );
}

/** Body for POST /message/find (buscar mensagens em um chat). */
export type FindMessagesParams = {
  token: string;
  chatid: string;
  limit?: number;
  offset?: number;
  id?: string;
  track_source?: string;
  track_id?: string;
};

/** Resposta típica: lista de mensagens com id, from, body, fromMe, etc. */
export type FindMessagesResult = {
  messages?: Array<{
    id?: string;
    from?: string;
    body?: string;
    fromMe?: boolean;
    timestamp?: number;
    [k: string]: unknown;
  }>;
  [k: string]: unknown;
};

export async function findMessages(params: FindMessagesParams): Promise<FindMessagesResult> {
  const base = getBaseUrl();
  const body: Record<string, unknown> = {
    chatid: params.chatid,
    limit: params.limit ?? 100,
    offset: params.offset ?? 0,
  };
  if (params.id != null) body.id = params.id;
  if (params.track_source != null) body.track_source = params.track_source;
  if (params.track_id != null) body.track_id = params.track_id;
  const res = await fetchWithTimeout(`${base}/message/find`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      token: params.token,
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    await discardBody(res);
    throw uazapiHttpError("message/find", res.status);
  }
  return res.json() as Promise<FindMessagesResult>;
}

/** Envia uma figurinha (sticker) — POST /send/media com type sticker. */
export async function sendSticker(params: {
  token: string;
  number: string;
  url: string;
}): Promise<unknown> {
  const base = getBaseUrl();
  const normalized = params.number.replace(/\D/g, "");
  const res = await fetchWithTimeout(`${base}/send/media`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      token: params.token,
    },
    body: JSON.stringify({ number: normalized, type: "sticker", url: params.url }),
  });

  if (!res.ok) {
    await discardBody(res);
    throw uazapiHttpError("send/media", res.status);
  }

  return res.json();
}

/** Botão que copia a chave. Não cobra: o cliente cola no app do banco. POST /send/menu. */
export async function sendMenu(params: {
  token: string;
  number: string;
  text: string;
  choices: string[];
  footerText?: string;
}): Promise<unknown> {
  const base = getBaseUrl();
  const normalized = params.number.replace(/\D/g, "");
  const res = await fetchWithTimeout(`${base}/send/menu`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      token: params.token,
    },
    body: JSON.stringify({
      number: normalized,
      type: "button",
      text: params.text,
      choices: params.choices,
      ...(params.footerText ? { footerText: params.footerText } : {}),
    }),
  });

  if (!res.ok) {
    await discardBody(res);
    throw uazapiHttpError("send/menu", res.status);
  }

  return res.json();
}

/** Envia botão de pagamento PIX nativo — POST /send/request-payment. */
export async function sendPixRequest(params: {
  token: string;
  number: string;
  amount: number;
  description: string;
  pixKey: string;
  name: string;
  city: string;
}): Promise<unknown> {
  const base = getBaseUrl();
  const normalized = params.number.replace(/\D/g, "");
  const res = await fetchWithTimeout(`${base}/send/request-payment`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      token: params.token,
    },
    body: JSON.stringify({
      number: normalized,
      amount: params.amount,
      description: params.description,
      pixKey: params.pixKey,
      name: params.name,
      city: params.city,
    }),
  });

  if (!res.ok) {
    await discardBody(res);
    throw uazapiHttpError("send/request-payment", res.status);
  }

  return res.json();
}

export async function instanceDisconnect(token: string): Promise<unknown> {
  const base = getBaseUrl();
  const res = await fetchWithTimeout(`${base}/instance/disconnect`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      token,
    },
    body: JSON.stringify({}),
  });

  if (!res.ok) {
    await discardBody(res);
    throw uazapiHttpError("instance/disconnect", res.status);
  }

  return res.json();
}

/** Teto do áudio baixado do cliente (Whisper aceita até 25 MB). */
export const UAZAPI_MEDIA_MAX_BYTES = 25 * 1024 * 1024;
const UAZAPI_MEDIA_TIMEOUT_MS = 20_000;

/** Resposta de POST /message/download (uazapiGO V2). */
export type UazapiDownloadResult = {
  fileURL?: string;
  base64Data?: string;
  base64?: string;
  mimetype?: string;
  [k: string]: unknown;
};

export type UazapiDownloadedMedia = { base64: string; mimetype?: string };

/**
 * POST /message/download — pede à Uazapi a mídia de uma mensagem recebida.
 * O token vai só no header e nunca entra em erro nem em log.
 */
export async function downloadMessageMedia(
  params: { token: string; id: string; generateMp3?: boolean; returnBase64?: boolean } & UazapiHttpOpts,
): Promise<UazapiDownloadResult> {
  const base = getBaseUrl(params);
  const res = await fetchWithTimeout(`${base}/message/download`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      token: params.token,
    },
    body: JSON.stringify({
      id: params.id,
      generate_mp3: params.generateMp3 ?? true,
      return_base64: params.returnBase64 ?? false,
    }),
    timeoutMs: UAZAPI_MEDIA_TIMEOUT_MS,
    fetchImpl: params.fetchImpl,
    allowLocal: params.allowLocal,
    lookup: params.lookup,
  });
  if (!res.ok) {
    await discardBody(res);
    throw uazapiHttpError("message/download", res.status);
  }
  return (await res.json()) as UazapiDownloadResult;
}

function mimeFromUrl(url: string): string | undefined {
  const path = url.split(/[?#]/)[0]?.toLowerCase() ?? "";
  if (path.endsWith(".mp3")) return "audio/mpeg";
  if (path.endsWith(".ogg") || path.endsWith(".oga") || path.endsWith(".opus")) return "audio/ogg";
  if (path.endsWith(".m4a") || path.endsWith(".mp4")) return "audio/mp4";
  if (path.endsWith(".wav")) return "audio/wav";
  if (path.endsWith(".webm")) return "audio/webm";
  return undefined;
}

/** Lê o corpo até `maxBytes`; acima disso aborta (não carrega áudio gigante na memória). */
async function readBodyCapped(res: Response, maxBytes: number): Promise<Buffer> {
  const declared = Number(res.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > maxBytes) {
    await discardBody(res);
    throw new Error("Uazapi: mídia acima do limite.");
  }
  if (!res.body) return Buffer.from(await res.arrayBuffer());
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  // O timeout do fetch cobre só os headers; o corpo tem o próprio prazo.
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    reader.cancel().catch(() => {});
  }, UAZAPI_MEDIA_TIMEOUT_MS);
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (timedOut) throw new Error("Uazapi: download da mídia excedeu o tempo.");
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error("Uazapi: mídia acima do limite.");
      }
      chunks.push(value);
    }
  } finally {
    clearTimeout(timer);
  }
  return Buffer.concat(chunks);
}

/** Baixa o arquivo da fileURL (sem o token da instância), com timeout, SSRF guard e teto de tamanho. */
async function fetchFileUrl(
  fileURL: string,
  opts: UazapiHttpOpts & { maxBytes: number },
): Promise<Buffer> {
  const res = await fetchWithTimeout(fileURL, {
    method: "GET",
    timeoutMs: UAZAPI_MEDIA_TIMEOUT_MS,
    fetchImpl: opts.fetchImpl,
    allowLocal: opts.allowLocal,
    lookup: opts.lookup,
  });
  if (!res.ok) {
    await discardBody(res);
    throw uazapiHttpError("download do arquivo", res.status);
  }
  return readBodyCapped(res, opts.maxBytes);
}

function base64Within(b64: string, maxBytes: number): string {
  const clean = b64.replace(/^data:[^;,]+;base64,/, "").replace(/\s+/g, "");
  if (Math.floor((clean.length * 3) / 4) > maxBytes) throw new Error("Uazapi: mídia acima do limite.");
  return clean;
}

function mimeFromDataUri(b64: string): string | undefined {
  return /^data:([^;,]+);base64,/.exec(b64)?.[1];
}

/**
 * Áudio de uma mensagem recebida pela Uazapi, em base64.
 * Ordem: fileURL (bytes, limite de tamanho) → base64Data/base64 da mesma resposta →
 * nova chamada com return_base64. Tenta cada id candidato (messageid puro e id com prefixo do dono).
 */
export async function downloadInboundAudio(
  params: { token: string; messageIds: string[]; maxBytes?: number } & UazapiHttpOpts,
): Promise<UazapiDownloadedMedia> {
  const maxBytes = params.maxBytes ?? UAZAPI_MEDIA_MAX_BYTES;
  const ids = [...new Set(params.messageIds.map((id) => String(id ?? "").trim()).filter(Boolean))];
  if (!ids.length) throw new Error("Uazapi: mensagem sem id para baixar a mídia.");
  const http: UazapiHttpOpts = {
    baseUrl: params.baseUrl,
    fetchImpl: params.fetchImpl,
    allowLocal: params.allowLocal,
    lookup: params.lookup,
  };
  let lastError: unknown = null;
  for (const id of ids) {
    try {
      const first = await downloadMessageMedia({ ...http, token: params.token, id, generateMp3: true, returnBase64: false });
      const inline = first.base64Data ?? first.base64;
      if (typeof first.fileURL === "string" && first.fileURL.trim()) {
        try {
          const buf = await fetchFileUrl(first.fileURL.trim(), { ...http, maxBytes });
          if (buf.length) {
            return {
              base64: buf.toString("base64"),
              mimetype: first.mimetype ?? mimeFromUrl(first.fileURL) ?? "audio/mpeg",
            };
          }
        } catch (e) {
          lastError = e;
        }
      }
      if (typeof inline === "string" && inline.trim()) {
        return { base64: base64Within(inline, maxBytes), mimetype: first.mimetype ?? mimeFromDataUri(inline) ?? "audio/mpeg" };
      }
      const second = await downloadMessageMedia({ ...http, token: params.token, id, generateMp3: true, returnBase64: true });
      const b64 = second.base64Data ?? second.base64;
      if (typeof b64 === "string" && b64.trim()) {
        return { base64: base64Within(b64, maxBytes), mimetype: second.mimetype ?? mimeFromDataUri(b64) ?? "audio/mpeg" };
      }
      lastError = new Error("Uazapi: resposta sem mídia.");
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Uazapi: falha ao baixar a mídia.");
}


const UAZAPI_AVATAR_TIMEOUT_MS = 8_000;

/**
 * Busca a foto de perfil de um contato — POST /chat/avatar (header `token`).
 * Body: { number, preview, force }. Retorno: { url } (vazio quando o contato não tem foto pública).
 * `url` vazio/ausente → null. 404 → null. Timeout curto (8 s) para não travar inbound/IA.
 * Número: só dígitos, com DDI 55 para nacionais de 10/11 dígitos (mesmo formato dos demais envios).
 */
export async function fetchUazapiChatAvatar(
  params: {
    token: string;
    number: string;
    preview?: boolean;
    force?: boolean;
    timeoutMs?: number;
  },
  opts?: UazapiHttpOpts,
): Promise<string | null> {
  const base = getBaseUrl(opts);
  const digits = params.number.replace(/\D/g, "");
  if (!digits) return null;
  const number = digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
  const res = await fetchWithTimeout(`${base}/chat/avatar`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      token: params.token,
    },
    body: JSON.stringify({
      number,
      preview: params.preview ?? false,
      force: params.force ?? false,
    }),
    timeoutMs: params.timeoutMs ?? UAZAPI_AVATAR_TIMEOUT_MS,
    fetchImpl: opts?.fetchImpl,
    allowLocal: opts?.allowLocal,
    lookup: opts?.lookup,
  });

  if (res.status === 404) {
    await discardBody(res);
    return null;
  }
  if (!res.ok) {
    await discardBody(res);
    throw uazapiHttpError("chat/avatar", res.status);
  }

  let data: unknown;
  try {
    data = await res.json();
  } catch {
    return null;
  }
  const rec = data && typeof data === "object" ? (data as Record<string, unknown>) : null;
  const nested = rec?.data && typeof rec.data === "object" ? (rec.data as Record<string, unknown>) : null;
  const url = rec?.url ?? rec?.URL ?? rec?.avatar ?? rec?.profilePictureUrl ?? nested?.url;
  if (typeof url !== "string") return null;
  const trimmed = url.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : null;
}

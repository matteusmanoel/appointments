import { describe, expect, it, vi } from "vitest";
import { fetchUazapiChatAvatar } from "../integrations/uazapi/client.js";
import {
  isStoredClientPhotoUrl,
  isTemporaryWhatsAppPhotoUrl,
  publicApiOrigin,
  storedClientPhotoPath,
  verifyClientPhotoSignature,
} from "../clients/client-photo-storage.js";

const lookup = async () => ["203.0.113.10"];
const opts = (fetchImpl: typeof fetch) => ({ baseUrl: "https://uazapi.example.com", fetchImpl, lookup });

describe("fetchUazapiChatAvatar", () => {
  it("POST /chat/avatar com header token e body padrão; devolve url", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ url: "https://pps.whatsapp.net/a.jpg" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    ) as unknown as typeof fetch;
    const url = await fetchUazapiChatAvatar({ token: "tok", number: "+55 (45) 99999-0000" }, opts(fetchImpl));
    expect(url).toBe("https://pps.whatsapp.net/a.jpg");
    const [calledUrl, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(String(calledUrl)).toBe("https://uazapi.example.com/chat/avatar");
    expect((init as RequestInit).method).toBe("POST");
    expect((init as RequestInit).headers).toMatchObject({ token: "tok" });
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({
      number: "5545999990000",
      preview: false,
      force: false,
    });
  });

  it("acrescenta DDI 55 em número nacional de 11 dígitos", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ url: "" }), { status: 200 })) as unknown as typeof fetch;
    await fetchUazapiChatAvatar({ token: "tok", number: "45999990000" }, opts(fetchImpl));
    const [, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(JSON.parse(String((init as RequestInit).body)).number).toBe("5545999990000");
  });

  it("url vazia/ausente → null (sem foto pública)", async () => {
    const empty = vi.fn(async () => new Response(JSON.stringify({ url: "" }), { status: 200 })) as unknown as typeof fetch;
    expect(await fetchUazapiChatAvatar({ token: "t", number: "5545999990000" }, opts(empty))).toBeNull();
    const missing = vi.fn(async () => new Response(JSON.stringify({}), { status: 200 })) as unknown as typeof fetch;
    expect(await fetchUazapiChatAvatar({ token: "t", number: "5545999990000" }, opts(missing))).toBeNull();
    const notFound = vi.fn(async () => new Response("{}", { status: 404 })) as unknown as typeof fetch;
    expect(await fetchUazapiChatAvatar({ token: "t", number: "5545999990000" }, opts(notFound))).toBeNull();
  });

  it("erro HTTP lança sem expor token", async () => {
    const bad = vi.fn(async () => new Response("{}", { status: 401 })) as unknown as typeof fetch;
    await expect(fetchUazapiChatAvatar({ token: "segredo", number: "5545999990000" }, opts(bad))).rejects.toThrow(
      /chat\/avatar/,
    );
  });

  it("timeout aborta e lança", async () => {
    const slow = vi.fn(
      (_u: unknown, init?: RequestInit) =>
        new Promise<Response>((_res, rej) => {
          init?.signal?.addEventListener("abort", () => rej(Object.assign(new Error("aborted"), { name: "AbortError" })));
        }),
    ) as unknown as typeof fetch;
    await expect(
      fetchUazapiChatAvatar({ token: "t", number: "5545999990000", timeoutMs: 20 }, opts(slow)),
    ).rejects.toThrow(/tempo/);
  });
});

describe("armazenamento de foto de cliente", () => {
  const shop = "11111111-1111-4111-8111-111111111111";
  const client = "22222222-2222-4222-8222-222222222222";

  it("assinatura válida passa; adulterada falha", () => {
    const path = storedClientPhotoPath(shop, client);
    const sig = path.split("/").pop()!;
    expect(verifyClientPhotoSignature(shop, client, sig)).toBe(true);
    expect(verifyClientPhotoSignature(shop, client, "0".repeat(32))).toBe(false);
    expect(verifyClientPhotoSignature("nao-uuid", client, sig)).toBe(false);
  });

  it("origem pública vem da URL de webhook já configurada", () => {
    expect(publicApiOrigin({ UAZAPI_WEBHOOK_PUBLIC_URL: "https://api.example.com/api/webhooks/uazapi" })).toBe(
      "https://api.example.com",
    );
  });

  it("classifica URLs", () => {
    expect(isTemporaryWhatsAppPhotoUrl("https://pps.whatsapp.net/x.jpg")).toBe(true);
    expect(isTemporaryWhatsAppPhotoUrl("https://cdn.exemplo.com/x.jpg")).toBe(false);
    expect(isStoredClientPhotoUrl(`https://api.example.com/api/public/client-photos/${shop}/${client}/a`)).toBe(true);
  });
});

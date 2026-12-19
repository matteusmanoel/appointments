import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.fn();
const loadConnection = vi.fn();
const fetchProfilePictureUrl = vi.fn();
const fetchUazapiChatAvatar = vi.fn();
const persistClientPhoto = vi.fn();
const decrypt = vi.fn();

vi.mock("../db.js", () => ({ pool: { query: (...a: unknown[]) => query(...a) } }));
vi.mock("../integrations/whatsapp/index.js", () => ({
  loadConnection: (...a: unknown[]) => loadConnection(...a),
}));
vi.mock("../integrations/whatsapp/evolution-client.js", () => ({
  fetchProfilePictureUrl: (...a: unknown[]) => fetchProfilePictureUrl(...a),
}));
vi.mock("../integrations/whatsapp/provider-config.js", () => ({
  evolutionInstanceNameFor: (_shop: string, existing?: string | null) => existing ?? "navalhia-x",
}));
vi.mock("../integrations/whatsapp/noop-outbound.js", () => ({ isNoopWhatsAppOutbound: () => false }));
vi.mock("../integrations/uazapi/client.js", () => ({
  fetchUazapiChatAvatar: (...a: unknown[]) => fetchUazapiChatAvatar(...a),
}));
vi.mock("../integrations/encryption.js", () => ({ decrypt: (...a: unknown[]) => decrypt(...a) }));
vi.mock("../config.js", () => ({ config: { appEncryptionKey: "k", jwtSecret: "test-secret" } }));
vi.mock("../clients/client-photo-storage.js", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../clients/client-photo-storage.js")>();
  return { ...orig, persistClientPhoto: (...a: unknown[]) => persistClientPhoto(...a) };
});

const SHOP = "11111111-1111-4111-8111-111111111111";
const CLIENT = "22222222-2222-4222-8222-222222222222";
const PHONE = "5545999990000";

function uazapiConn(status = "connected") {
  return {
    id: "c1",
    barbershop_id: SHOP,
    provider: "uazapi",
    status,
    uazapi_instance_token_encrypted: "enc",
    evolution_instance_name: null,
  };
}

function clientRow(photo: string | null) {
  return { rows: [{ id: CLIENT, photo_url: photo }] };
}

let mod: typeof import("../clients/sync-contact-photo.js");

beforeEach(async () => {
  vi.clearAllMocks();
  decrypt.mockReturnValue("plain-token");
  persistClientPhoto.mockResolvedValue(null);
  mod = await import("../clients/sync-contact-photo.js");
  mod.resetPhotoSyncMissCache();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("sync automático de foto (Uazapi)", () => {
  it("Uazapi com foto encontrada: busca sem fixar provider e salva (fallback URL quando S3 indisponível)", async () => {
    loadConnection.mockResolvedValue(uazapiConn());
    query.mockResolvedValueOnce(clientRow(null)).mockResolvedValueOnce({ rows: [] });
    fetchUazapiChatAvatar.mockResolvedValue("https://pps.whatsapp.net/foto.jpg");

    const out = await mod.syncClientPhotoIfMissing(SHOP, PHONE);

    expect(loadConnection).toHaveBeenCalledWith(SHOP);
    expect(fetchUazapiChatAvatar).toHaveBeenCalledWith(
      expect.objectContaining({ token: "plain-token", number: PHONE, preview: false }),
    );
    expect(fetchProfilePictureUrl).not.toHaveBeenCalled();
    expect(out).toBe("https://pps.whatsapp.net/foto.jpg");
    const upd = query.mock.calls[1]!;
    expect(String(upd[0])).toContain("UPDATE public.clients");
    expect(upd[1]).toEqual([SHOP, CLIENT, "https://pps.whatsapp.net/foto.jpg", null]);
  });

  it("salva a URL estável do S3 quando a cópia funciona", async () => {
    loadConnection.mockResolvedValue(uazapiConn());
    query.mockResolvedValueOnce(clientRow(null)).mockResolvedValueOnce({ rows: [] });
    fetchUazapiChatAvatar.mockResolvedValue("https://pps.whatsapp.net/foto.jpg");
    const stable = `https://api.example.com/api/public/client-photos/${SHOP}/${CLIENT}/abc?v=1`;
    persistClientPhoto.mockResolvedValue(stable);

    const out = await mod.syncClientPhotoIfMissing(SHOP, PHONE);
    expect(persistClientPhoto).toHaveBeenCalledWith(SHOP, CLIENT, "https://pps.whatsapp.net/foto.jpg");
    expect(out).toBe(stable);
  });

  it("Uazapi com url vazia (sem foto pública): não grava e não lança", async () => {
    loadConnection.mockResolvedValue(uazapiConn());
    query.mockResolvedValueOnce(clientRow(null));
    fetchUazapiChatAvatar.mockResolvedValue(null);

    await expect(mod.syncClientPhotoIfMissing(SHOP, PHONE)).resolves.toBeNull();
    expect(query).toHaveBeenCalledTimes(1);

    // segunda mensagem do mesmo cliente não chama a Uazapi de novo (cache de ausência)
    query.mockResolvedValueOnce(clientRow(null));
    await mod.syncClientPhotoIfMissing(SHOP, PHONE);
    expect(fetchUazapiChatAvatar).toHaveBeenCalledTimes(1);
  });

  it("erro/timeout da Uazapi não quebra o atendimento", async () => {
    loadConnection.mockResolvedValue(uazapiConn());
    query.mockResolvedValueOnce(clientRow(null));
    fetchUazapiChatAvatar.mockRejectedValue(new Error("Uazapi não respondeu a tempo"));
    await expect(mod.syncClientPhotoIfMissing(SHOP, PHONE)).resolves.toBeNull();
  });

  it("sem conexão ativa: retorna null sem chamar provider", async () => {
    loadConnection.mockResolvedValue(uazapiConn("disconnected"));
    query.mockResolvedValueOnce(clientRow(null));
    await expect(mod.syncClientPhotoIfMissing(SHOP, PHONE)).resolves.toBeNull();
    expect(fetchUazapiChatAvatar).not.toHaveBeenCalled();
  });

  it("pula quando já tem foto no S3 ou foto manual; refaz quando só há link temporário do WhatsApp", async () => {
    loadConnection.mockResolvedValue(uazapiConn());
    query.mockResolvedValueOnce(clientRow(`https://api.example.com/api/public/client-photos/${SHOP}/${CLIENT}/abc`));
    await mod.syncClientPhotoIfMissing(SHOP, PHONE);
    query.mockResolvedValueOnce(clientRow("https://exemplo.com/minha-foto.png"));
    await mod.syncClientPhotoIfMissing(SHOP, PHONE);
    expect(fetchUazapiChatAvatar).not.toHaveBeenCalled();

    query.mockResolvedValueOnce(clientRow("https://pps.whatsapp.net/antiga.jpg")).mockResolvedValueOnce({ rows: [] });
    fetchUazapiChatAvatar.mockResolvedValue("https://pps.whatsapp.net/nova.jpg");
    persistClientPhoto.mockResolvedValue(`https://api.example.com/api/public/client-photos/${SHOP}/${CLIENT}/abc`);
    await mod.syncClientPhotoIfMissing(SHOP, PHONE);
    expect(fetchUazapiChatAvatar).toHaveBeenCalledTimes(1);
  });

  it("compatibilidade Evolution: usa fetchProfilePictureUrl da instância", async () => {
    loadConnection.mockResolvedValue({
      ...uazapiConn(),
      provider: "evolution",
      evolution_instance_name: "navalhia-evo",
      uazapi_instance_token_encrypted: null,
    });
    query.mockResolvedValueOnce(clientRow(null)).mockResolvedValueOnce({ rows: [] });
    fetchProfilePictureUrl.mockResolvedValue("https://pps.whatsapp.net/evo.jpg");

    const out = await mod.syncClientPhotoIfMissing(SHOP, PHONE);
    expect(fetchProfilePictureUrl).toHaveBeenCalledWith("navalhia-evo", PHONE);
    expect(fetchUazapiChatAvatar).not.toHaveBeenCalled();
    expect(out).toBe("https://pps.whatsapp.net/evo.jpg");
  });

  it("scheduleClientPhotoSync é não bloqueante mesmo com falha", async () => {
    query.mockRejectedValue(new Error("db down"));
    expect(() => mod.scheduleClientPhotoSync(SHOP, PHONE)).not.toThrow();
    await new Promise((r) => setTimeout(r, 10));
  });
});

describe("sync manual (botão)", () => {
  it("409 genérico quando não há conexão ativa", async () => {
    loadConnection.mockResolvedValue(null);
    const r = await mod.syncClientPhotoManual(SHOP, PHONE);
    expect(r).toEqual({ status: 409, error: "WhatsApp não está conectado." });
  });

  it("404 quando o contato não tem foto pública", async () => {
    loadConnection.mockResolvedValue(uazapiConn());
    fetchUazapiChatAvatar.mockResolvedValue(null);
    const r = await mod.syncClientPhotoManual(SHOP, PHONE);
    expect(r.status).toBe(404);
  });

  it("200 força nova busca na Uazapi e grava", async () => {
    loadConnection.mockResolvedValue(uazapiConn());
    fetchUazapiChatAvatar.mockResolvedValue("https://pps.whatsapp.net/foto.jpg");
    query.mockResolvedValueOnce(clientRow("https://antiga")).mockResolvedValueOnce({ rows: [{ photo_url: "https://pps.whatsapp.net/foto.jpg" }] });
    const r = await mod.syncClientPhotoManual(SHOP, PHONE);
    expect(fetchUazapiChatAvatar).toHaveBeenCalledWith(expect.objectContaining({ force: true }));
    expect(r).toEqual({ status: 200, photo_url: "https://pps.whatsapp.net/foto.jpg" });
  });

  it("502 quando o provider falha", async () => {
    loadConnection.mockResolvedValue(uazapiConn());
    fetchUazapiChatAvatar.mockRejectedValue(new Error("HTTP 500"));
    const r = await mod.syncClientPhotoManual(SHOP, PHONE);
    expect(r.status).toBe(502);
  });
});

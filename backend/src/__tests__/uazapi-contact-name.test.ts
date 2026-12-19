import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import {
  extractUazapiContactName,
  sanitizeWhatsAppContactName,
} from "../integrations/whatsapp/contact-name.js";
import { parseUazapiInbound } from "../routes/webhooks.js";

describe("sanitizeWhatsAppContactName", () => {
  it("aceita nomes válidos e normaliza espaços", () => {
    expect(sanitizeWhatsAppContactName("João da Silva")).toBe("João da Silva");
    expect(sanitizeWhatsAppContactName("  Maria   Clara ")).toBe("Maria Clara");
    expect(sanitizeWhatsAppContactName("Ana ✨")).toBe("Ana ✨");
    expect(sanitizeWhatsAppContactName("Zé 2 Irmãos")).toBe("Zé 2 Irmãos");
  });

  it("rejeita vazio / só espaços / não-string", () => {
    expect(sanitizeWhatsAppContactName("")).toBeNull();
    expect(sanitizeWhatsAppContactName("   \n\t ")).toBeNull();
    expect(sanitizeWhatsAppContactName(null)).toBeNull();
    expect(sanitizeWhatsAppContactName(undefined)).toBeNull();
    expect(sanitizeWhatsAppContactName(123)).toBeNull();
    expect(sanitizeWhatsAppContactName({ name: "x" })).toBeNull();
  });

  it("rejeita URLs", () => {
    expect(sanitizeWhatsAppContactName("https://pps.whatsapp.net/v/t61/foto.jpg")).toBeNull();
    expect(sanitizeWhatsAppContactName("http://example.com/a")).toBeNull();
    expect(sanitizeWhatsAppContactName("www.navalhia.com")).toBeNull();
    expect(sanitizeWhatsAppContactName("navalhia.com.br")).toBeNull();
  });

  it("rejeita telefones e JIDs", () => {
    expect(sanitizeWhatsAppContactName("+55 45 99999-9999")).toBeNull();
    expect(sanitizeWhatsAppContactName("5545999999999")).toBeNull();
    expect(sanitizeWhatsAppContactName("(45) 99999-9999")).toBeNull();
    expect(sanitizeWhatsAppContactName("5545999999999@s.whatsapp.net")).toBeNull();
    expect(sanitizeWhatsAppContactName("123456789@lid")).toBeNull();
  });

  it("limita o tamanho a 120 caracteres", () => {
    const long = "a".repeat(200);
    expect(sanitizeWhatsAppContactName(long)).toHaveLength(120);
  });
});

describe("extractUazapiContactName", () => {
  it("lê message.senderName (formato v2 da Uazapi)", () => {
    const body = {
      EventType: "messages",
      instanceName: "navalhia-x",
      message: {
        id: "5511999999999:ABC",
        messageid: "ABC",
        chatid: "5545988887777@s.whatsapp.net",
        sender: "5545988887777@s.whatsapp.net",
        senderName: "Carlos Barba",
        fromMe: false,
        isGroup: false,
        messageType: "Conversation",
        text: "Oi",
      },
    };
    expect(extractUazapiContactName(body)).toBe("Carlos Barba");
    const parsed = parseUazapiInbound(body as never);
    expect(parsed.skip).toBe(false);
    expect(parsed.contactName).toBe("Carlos Barba");
  });

  it("lê chat.wa_name e chat.name quando message não traz nome", () => {
    expect(
      extractUazapiContactName({
        instance: "i",
        chat: { wa_name: "Pedro Whats", name: "Pedro Agenda" },
        message: { senderName: "" },
      }),
    ).toBe("Pedro Whats");
    expect(extractUazapiContactName({ instance: "i", chat: { name: "Pedro Agenda" }, message: {} })).toBe(
      "Pedro Agenda",
    );
  });

  it("lê pushName e o envelope data.message", () => {
    expect(extractUazapiContactName({ data: { message: { pushName: "Lucas" } } })).toBe("Lucas");
  });

  it("pula senderName com URL/telefone e usa o próximo campo válido", () => {
    expect(
      extractUazapiContactName({
        message: { senderName: "https://pps.whatsapp.net/v/foto.jpg" },
        chat: { wa_name: "Fernanda" },
      }),
    ).toBe("Fernanda");
    expect(
      extractUazapiContactName({
        message: { senderName: "+55 45 99999-9999" },
        chat: { name: "5545999999999" },
      }),
    ).toBeNull();
  });

  it("devolve null quando não há campos de nome", () => {
    expect(extractUazapiContactName({ instance: "i", message: { text: "oi" } })).toBeNull();
    expect(extractUazapiContactName(null)).toBeNull();
    expect(extractUazapiContactName("x")).toBeNull();
  });

  it("não usa senderName de mensagem fromMe (seria o nome da barbearia)", () => {
    expect(extractUazapiContactName({ message: { fromMe: true, senderName: "Barbearia Navalha" } })).toBeNull();
  });

  it("áudio da Uazapi também expõe contactName", () => {
    const body = {
      instance: "inst1",
      chat: { wa_name: "Rafael" },
      message: {
        id: "a1",
        sender: "5545988887777@s.whatsapp.net",
        sender_pn: "5545988887777@s.whatsapp.net",
        fromMe: false,
        messageType: "AudioMessage",
        type: "media",
      },
    };
    const parsed = parseUazapiInbound(body as never);
    expect(parsed.mediaKind).toBe("audio");
    expect(parsed.contactName).toBe("Rafael");
  });
});

const dbAvailable = await (async () => {
  try {
    const { pool } = await import("../db.js");
    await pool.query("SELECT whatsapp_contact_name, name_confirmed FROM public.clients LIMIT 0");
    return true;
  } catch {
    return false;
  }
})();

describe.skipIf(!dbAvailable)("rememberWhatsAppContactName (Postgres local)", () => {
  let pool: typeof import("../db.js").pool;
  let remember: typeof import("../integrations/whatsapp/inbound.js").rememberWhatsAppContactName;
  let shopId = "";
  const phone = "5545988887777";

  const row = async () =>
    (
      await pool.query<{ name: string; whatsapp_contact_name: string | null; name_confirmed: boolean }>(
        "SELECT name, whatsapp_contact_name, name_confirmed FROM public.clients WHERE barbershop_id = $1",
        [shopId],
      )
    ).rows;

  beforeAll(async () => {
    ({ pool } = await import("../db.js"));
    ({ rememberWhatsAppContactName: remember } = await import("../integrations/whatsapp/inbound.js"));
    const slug = "ln31-" + Date.now().toString(36);
    const shop = await pool.query<{ id: string }>(
      `INSERT INTO public.barbershops (name, phone, billing_plan, slug, business_hours)
       VALUES ($1, '5511999990003', 'pro', $2, '{}'::jsonb) RETURNING id`,
      ["LN31 " + slug, slug],
    );
    shopId = shop.rows[0].id;
  });

  afterAll(async () => {
    if (shopId) await pool.query("DELETE FROM public.barbershops WHERE id = $1", [shopId]);
  });

  beforeEach(async () => {
    await pool.query("DELETE FROM public.clients WHERE barbershop_id = $1", [shopId]);
  });

  it("cliente novo (1ª mensagem): cria registro mínimo não confirmado com o nome do WhatsApp", async () => {
    await remember(shopId, phone, "Carlos Barba");
    expect(await row()).toEqual([{ name: "Cliente", whatsapp_contact_name: "Carlos Barba", name_confirmed: false }]);
  });

  it("não grava URL nem telefone como nome", async () => {
    await remember(shopId, phone, "https://pps.whatsapp.net/v/foto.jpg");
    await remember(shopId, phone, "+55 45 98888-7777");
    expect(await row()).toEqual([]);
  });

  it("sobrescreve whatsapp_contact_name inválido (URL) já gravado, sem mexer no nome confirmado", async () => {
    await pool.query(
      `INSERT INTO public.clients (barbershop_id, name, phone, whatsapp_contact_name, name_confirmed)
       VALUES ($1, 'Carlos Real', $2, 'https://pps.whatsapp.net/v/foto.jpg', true)`,
      [shopId, phone],
    );
    await remember(shopId, "45988887777", "Carlos Barba");
    expect(await row()).toEqual([{ name: "Carlos Real", whatsapp_contact_name: "Carlos Barba", name_confirmed: true }]);
  });

  it("valor inválido não apaga um nome válido já gravado", async () => {
    await pool.query(
      `INSERT INTO public.clients (barbershop_id, name, phone, whatsapp_contact_name, name_confirmed)
       VALUES ($1, 'Cliente', $2, 'Carlos Barba', false)`,
      [shopId, phone],
    );
    await remember(shopId, phone, "https://x.com/a.png");
    expect((await row())[0].whatsapp_contact_name).toBe("Carlos Barba");
  });
});

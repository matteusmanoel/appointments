import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";

const created: Record<string, unknown>[] = [];
const state = vi.hoisted(() => {
  process.env.CORS_ORIGIN = "https://navalhia.com,https://www.navalhia.com";
  process.env.STRIPE_SECRET_KEY = "sk_test_fake_for_unit_tests";
  process.env.STRIPE_PRICE_ID_PRO = "price_pro_fake";
  process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
  return { waMode: "none" as "none" | "connected" | "db_down", barbersDown: false };
});

vi.mock("../db.js", () => ({
  pool: {
    query: async (sql: string) => {
      if (state.barbersDown && /FROM public\.barbers\b/.test(sql)) throw new Error("Connection terminated due to connection timeout");
      return { rows: [], rowCount: 0 };
    },
  },
}));

vi.mock("stripe", () => {
  class FakeStripe {
    checkout = {
      sessions: {
        create: async (args: Record<string, unknown>) => {
          created.push(args);
          return { url: "https://checkout.example/s", client_secret: "cs_fake" };
        },
      },
    };
    webhooks = { constructEvent: () => ({}) };
  }
  return { default: FakeStripe };
});

vi.mock("../integrations/whatsapp/index.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../integrations/whatsapp/index.js")>();
  return {
    ...actual,
    getWhatsApp: async () => {
      if (state.waMode === "none") throw new actual.WhatsAppNotConnectedError();
      if (state.waMode === "db_down") throw new Error("db down");
      return { status: async () => ({ status: "connected", connected: true }) };
    },
  };
});

import { app } from "../app.js";
import { config } from "../config.js";

const SHOP = "11111111-1111-4111-8111-111111111111";
function token(role = "admin"): string {
  return jwt.sign({ profileId: "p1", barbershopId: SHOP, role, email: "qa@example.test" }, config.jwtSecret);
}

describe("GET /api/integrations/whatsapp/status", () => {
  it("barbearia autenticada sem instância recebe 200 com estado desconectado", async () => {
    state.waMode = "none";
    const res = await request(app)
      .get("/api/integrations/whatsapp/status")
      .set("Authorization", `Bearer ${token()}`)
      .set("Origin", "https://navalhia.com");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "disconnected", connected: false });
    expect(res.headers["access-control-allow-origin"]).toBe("https://navalhia.com");
  });

  it("mantém o contrato quando há conexão", async () => {
    state.waMode = "connected";
    const res = await request(app).get("/api/integrations/whatsapp/status").set("Authorization", `Bearer ${token()}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: "connected", connected: true });
  });

  it("sem token continua 401", async () => {
    const res = await request(app).get("/api/integrations/whatsapp/status");
    expect(res.status).toBe(401);
  });

  it("falha real (não 'sem conexão') continua 500, com CORS", async () => {
    state.waMode = "db_down";
    const res = await request(app)
      .get("/api/integrations/whatsapp/status")
      .set("Authorization", `Bearer ${token()}`)
      .set("Origin", "https://navalhia.com");
    expect(res.status).toBe(500);
    expect(res.headers["access-control-allow-origin"]).toBe("https://navalhia.com");
  });
});

describe("CORS para navalhia.com inclusive em erro", () => {
  beforeEach(() => {
    state.barbersDown = false;
  });

  it("GET /api/barbers 401 (sem token) traz ACAO para navalhia.com e www", async () => {
    for (const origin of ["https://navalhia.com", "https://www.navalhia.com"]) {
      const res = await request(app).get("/api/barbers").set("Origin", origin);
      expect(res.status).toBe(401);
      expect(res.headers["access-control-allow-origin"]).toBe(origin);
      expect(res.headers["access-control-allow-credentials"]).toBe("true");
    }
  });

  it("GET /api/barbers com falha assíncrona do banco responde 500 com CORS (não fica pendurado)", async () => {
    state.barbersDown = true;
    for (const origin of ["https://navalhia.com", "https://www.navalhia.com"]) {
      const res = await request(app)
        .get("/api/barbers")
        .set("Authorization", `Bearer ${token()}`)
        .set("Origin", origin);
      expect(res.status).toBe(500);
      expect(res.body).toEqual({ error: "Internal server error" });
      expect(res.headers["access-control-allow-origin"]).toBe(origin);
      expect(res.headers["access-control-allow-credentials"]).toBe("true");
    }
  });

  it("GET /api/barbers autenticado normal responde 200 com CORS", async () => {
    const res = await request(app)
      .get("/api/barbers")
      .set("Authorization", `Bearer ${token()}`)
      .set("Origin", "https://navalhia.com");
    expect(res.status).toBe(200);
    expect(res.headers["access-control-allow-origin"]).toBe("https://navalhia.com");
  });

  it("404 de rota inexistente traz CORS", async () => {
    const res = await request(app).get("/api/nao-existe").set("Origin", "https://navalhia.com");
    expect(res.status).toBe(404);
    expect(res.headers["access-control-allow-origin"]).toBe("https://navalhia.com");
  });

  it("JSON inválido responde 400 com CORS", async () => {
    const res = await request(app)
      .post("/api/billing/checkout")
      .set("Origin", "https://navalhia.com")
      .set("Content-Type", "application/json")
      .send("{");
    expect(res.status).toBe(400);
    expect(res.headers["access-control-allow-origin"]).toBe("https://navalhia.com");
  });

  it("preflight OPTIONS responde com CORS", async () => {
    const res = await request(app)
      .options("/api/barbers")
      .set("Origin", "https://www.navalhia.com")
      .set("Access-Control-Request-Method", "GET")
      .set("Access-Control-Request-Headers", "authorization,content-type");
    expect(res.status).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe("https://www.navalhia.com");
  });

  it("origem não permitida não recebe ACAO, nem em erro", async () => {
    state.barbersDown = true;
    const res = await request(app)
      .get("/api/barbers")
      .set("Authorization", `Bearer ${token()}`)
      .set("Origin", "https://evil.example");
    expect(res.status).toBe(500);
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });
});

describe("Stripe Checkout em pt-BR", () => {
  const body = {
    barbershop_name: "Barbearia Teste",
    phone: "5545999990000",
    email: "dono@example.test",
    plan: "pro",
    whatsapp_risk_accepted: true,
  };
  let n = 0;
  const post = (path: string) =>
    request(app)
      .post(path)
      .set("x-forwarded-for", `10.79.0.${++n}`)
      .send(body);

  it("/api/billing/checkout cria a sessão com locale pt-BR", async () => {
    created.length = 0;
    const res = await post("/api/billing/checkout");
    expect(res.status).toBe(200);
    expect(created).toHaveLength(1);
    expect(created[0]!.locale).toBe("pt-BR");
  });

  it("/api/billing/checkout_embedded cria a sessão com locale pt-BR", async () => {
    created.length = 0;
    const res = await post("/api/billing/checkout_embedded");
    expect(res.status).toBe(200);
    expect(created).toHaveLength(1);
    expect(created[0]!.locale).toBe("pt-BR");
    expect(created[0]!.ui_mode).toBe("embedded");
  });
});

describe("rate limit responde 429 com CORS", () => {
  it("após estourar o limite, 429 traz ACAO", async () => {
    let last = await request(app).get("/api/plans").set("Origin", "https://navalhia.com").set("x-forwarded-for", "10.80.0.1");
    for (let i = 0; i < 130 && last.status !== 429; i++) {
      last = await request(app).get("/api/plans").set("Origin", "https://navalhia.com").set("x-forwarded-for", "10.80.0.1");
    }
    expect(last.status).toBe(429);
    expect(last.headers["access-control-allow-origin"]).toBe("https://navalhia.com");
  });
});

import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const created: Record<string, unknown>[] = [];
vi.hoisted(() => {
  process.env.STRIPE_SECRET_KEY = "sk_test_fake_for_unit_tests";
  process.env.STRIPE_PRICE_ID_PRO = "price_pro_fake";
});
vi.mock("../db.js", () => ({
  pool: { query: async () => ({ rows: [], rowCount: 0 }) },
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

import { app } from "../app.js";
import { promotionCodesParam } from "../routes/billing.js";

const body = {
  barbershop_name: "Barbearia Teste",
  phone: "5545999990000",
  email: "dono@example.test",
  plan: "pro",
  whatsapp_risk_accepted: true,
};

let n = 0;
const post = (path: string, b: object) =>
  request(app).post(path).set("x-forwarded-for", `10.79.${Math.floor(n / 250)}.${(n++ % 250) + 1}`).send(b);

describe("códigos promocionais no Checkout", () => {
  beforeEach(() => {
    created.length = 0;
  });

  it("POST /api/billing/checkout envia allow_promotion_codes: true e não envia discounts", async () => {
    const r = await post("/api/billing/checkout", body);
    expect(r.status).toBe(200);
    expect(created).toHaveLength(1);
    expect(created[0]!.allow_promotion_codes).toBe(true);
    expect(created[0]!.discounts).toBeUndefined();
    expect(created[0]!.mode).toBe("subscription");
  });

  it("POST /api/billing/checkout_embedded (ui_mode embedded) envia allow_promotion_codes: true e não envia discounts", async () => {
    const r = await post("/api/billing/checkout_embedded", body);
    expect(r.status).toBe(200);
    expect(r.body.client_secret).toBe("cs_fake");
    expect(created).toHaveLength(1);
    expect(created[0]!.allow_promotion_codes).toBe(true);
    expect(created[0]!.discounts).toBeUndefined();
    expect(created[0]!.ui_mode).toBe("embedded");
  });

  it("promotionCodesParam liga o campo quando não há discounts", () => {
    expect(promotionCodesParam()).toEqual({ allow_promotion_codes: true });
    expect(promotionCodesParam({})).toEqual({ allow_promotion_codes: true });
    expect(promotionCodesParam({ discounts: [] })).toEqual({ allow_promotion_codes: true });
  });

  it("promotionCodesParam não envia o campo quando há discounts pré-aplicado (regra da Stripe)", () => {
    expect(promotionCodesParam({ discounts: [{ coupon: "coupon_fake" }] })).toEqual({});
    expect(promotionCodesParam({ discounts: [{ promotion_code: "promo_fake" }] })).toEqual({});
  });
});

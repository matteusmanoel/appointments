import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

const mockQuery = vi.fn();
const mockConnect = vi.fn();

vi.mock("../db.js", () => ({
  pool: {
    query: (...args: unknown[]) => mockQuery(...args),
    connect: (...args: unknown[]) => mockConnect(...args),
  },
}));

const BARBERSHOP_ID = "11111111-1111-4111-8111-111111111111";
const PROFILE_ID = "22222222-2222-4222-8222-222222222222";
const CLIENT_ID = "33333333-3333-4333-8333-333333333333";
const REWARD_ID = "44444444-4444-4444-8444-444444444444";
const SERVICE_ID = "55555555-5555-4555-8555-555555555555";
const GRANT_ID = "66666666-6666-4666-8666-666666666666";

vi.mock("../middleware/auth.js", () => ({
  requireJwt: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    req.auth = {
      profileId: PROFILE_ID,
      barbershopId: BARBERSHOP_ID,
      role: "owner",
      email: "owner@barber.com",
    };
    req.barbershopId = BARBERSHOP_ID;
    next();
  },
  getBarbershopId: () => BARBERSHOP_ID,
}));

import { loyaltyRouter } from "./loyalty.js";

function createTestApp() {
  const app = express();
  app.use(express.json());
  app.use("/api/loyalty", loyaltyRouter);
  return app;
}

describe("loyaltyRouter — gestão de prêmios e atribuições", () => {
  beforeEach(() => {
    mockQuery.mockReset();
    mockConnect.mockReset();
  });

  it("GET /api/loyalty/stats retorna KPIs legados e novos de prêmios/atribuições", async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [] }) // expireOverdueGrants
      .mockResolvedValueOnce({ rows: [{ count: 14 }] }) // clientsWithPoints
      .mockResolvedValueOnce({ rows: [{ total: 320 }] }) // pointsThisMonth
      .mockResolvedValueOnce({ rows: [{ count: 2 }] }) // serviceRedemptionsThisMonth
      .mockResolvedValueOnce({ rows: [{ total_rewards: 5, active_rewards: 4 }] }) // rewardsSummary
      .mockResolvedValueOnce({
        rows: [{ total_grants: 12, available_grants: 6, redeemed_grants_this_month: 3 }],
      }); // grantsSummary

    const res = await request(createTestApp()).get("/api/loyalty/stats");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      clients_with_points: 14,
      points_distributed_this_month: 320,
      redemptions_this_month: 5,
      service_redemptions_this_month: 2,
      redeemed_grants_this_month: 3,
      active_rewards_count: 4,
      total_rewards_count: 5,
      available_grants_count: 6,
      total_grants_count: 12,
    });
  });

  it("POST /api/loyalty/rewards cria prêmio de desconto percentual válido", async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          id: REWARD_ID,
          barbershop_id: BARBERSHOP_ID,
          name: "20% OFF no Corte",
          description: "Válido de terça a quinta",
          points_required: 100,
          reward_type: "discount_percent",
          discount_value: 20,
          service_id: null,
          active: true,
          created_at: "2026-12-19T12:00:00.000Z",
          updated_at: "2026-12-19T12:00:00.000Z",
        },
      ],
    });

    const res = await request(createTestApp()).post("/api/loyalty/rewards").send({
      name: "20% OFF no Corte",
      description: "Válido de terça a quinta",
      points_required: 100,
      reward_type: "discount_percent",
      discount_value: 20,
    });

    expect(res.status).toBe(201);
    expect(res.body.id).toBe(REWARD_ID);
    expect(res.body.discount_value).toBe(20);
    expect(res.body.total_grants).toBe(0);
  });

  it("POST /api/loyalty/rewards rejeita desconto percentual > 100", async () => {
    const res = await request(createTestApp()).post("/api/loyalty/rewards").send({
      name: "Desconto inválido",
      reward_type: "discount_percent",
      discount_value: 150,
    });
    expect(res.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("PATCH /api/loyalty/rewards/:id atualiza prêmio e retorna 404 se inexistente", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const notFound = await request(createTestApp())
      .patch(`/api/loyalty/rewards/${REWARD_ID}`)
      .send({ active: false });
    expect(notFound.status).toBe(404);

    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: REWARD_ID,
            name: "Corte Grátis",
            description: null,
            points_required: 10,
            reward_type: "service_free",
            discount_value: null,
            service_id: SERVICE_ID,
            active: true,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ id: SERVICE_ID }] }) // validate service
      .mockResolvedValueOnce({
        rows: [
          {
            id: REWARD_ID,
            barbershop_id: BARBERSHOP_ID,
            name: "Corte Grátis VIP",
            description: null,
            points_required: 10,
            reward_type: "service_free",
            discount_value: null,
            service_id: SERVICE_ID,
            active: false,
            created_at: "2026-12-19T12:00:00.000Z",
            updated_at: "2026-12-19T12:05:00.000Z",
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ name: "Corte Degradê" }] });

    const ok = await request(createTestApp())
      .patch(`/api/loyalty/rewards/${REWARD_ID}`)
      .send({ name: "Corte Grátis VIP", active: false });

    expect(ok.status).toBe(200);
    expect(ok.body.name).toBe("Corte Grátis VIP");
    expect(ok.body.active).toBe(false);
    expect(ok.body.service_name).toBe("Corte Degradê");
  });

  it("DELETE /api/loyalty/rewards/:id remove prêmio existente", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ id: REWARD_ID }] });
    const res = await request(createTestApp()).delete(`/api/loyalty/rewards/${REWARD_ID}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ deleted: true, id: REWARD_ID });
  });

  it("POST /api/loyalty/grants atribui prêmio do catálogo manualmente sem debitar pontos", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: CLIENT_ID, name: "João Silva", phone: "5545999999999", loyalty_points: 50 }],
      }) // client
      .mockResolvedValueOnce({
        rows: [
          {
            id: REWARD_ID,
            name: "Barba Grátis",
            points_required: 100,
            reward_type: "service_free",
            discount_value: null,
            service_id: null,
          },
        ],
      }) // catalog reward
      .mockResolvedValueOnce({ rows: [{ id: GRANT_ID }] }) // insert grant
      .mockResolvedValueOnce({
        rows: [
          {
            id: GRANT_ID,
            barbershop_id: BARBERSHOP_ID,
            client_id: CLIENT_ID,
            client_name: "João Silva",
            client_phone: "5545999999999",
            reward_id: REWARD_ID,
            reward_name: "Barba Grátis",
            reward_type: "service_free",
            discount_value: null,
            service_id: null,
            service_name: null,
            points_spent: 0,
            status: "available",
            source: "manual",
            notes: "Aniversário do cliente",
            granted_by: PROFILE_ID,
            granted_at: "2026-12-19T12:00:00.000Z",
            redeemed_at: null,
            expires_at: "2026-12-31T23:59:59-03:00",
          },
        ],
      });

    const res = await request(createTestApp()).post("/api/loyalty/grants").send({
      client_id: CLIENT_ID,
      reward_id: REWARD_ID,
      notes: "Aniversário do cliente",
      expires_at: "2026-12-31",
    });

    expect(res.status).toBe(201);
    expect(res.body.id).toBe(GRANT_ID);
    expect(res.body.status).toBe("available");
    expect(res.body.points_spent).toBe(0);
    expect(res.body.notes).toBe("Aniversário do cliente");
  });

  it("POST /api/loyalty/grants rejeita deduct_points quando cliente não tem pontos suficientes", async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: CLIENT_ID, name: "João Silva", phone: "5545999999999", loyalty_points: 20 }],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            id: REWARD_ID,
            name: "Corte Grátis",
            points_required: 100,
            reward_type: "service_free",
            discount_value: null,
            service_id: null,
          },
        ],
      });

    const res = await request(createTestApp()).post("/api/loyalty/grants").send({
      client_id: CLIENT_ID,
      reward_id: REWARD_ID,
      deduct_points: true,
    });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Pontos insuficientes");
    expect(mockConnect).not.toHaveBeenCalled();
  });

  it("POST /api/loyalty/grants exige reward_id ou reward_name", async () => {
    const res = await request(createTestApp()).post("/api/loyalty/grants").send({
      client_id: CLIENT_ID,
    });
    expect(res.status).toBe(400);
  });

  it("GET /api/loyalty/grants aplica filtros de client_id e status", async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [] }) // expireOverdueGrants
      .mockResolvedValueOnce({
        rows: [{ id: GRANT_ID, client_id: CLIENT_ID, status: "available", reward_name: "Pomada" }],
      });

    const res = await request(createTestApp()).get(
      `/api/loyalty/grants?client_id=${CLIENT_ID}&status=available`
    );

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(mockQuery.mock.calls[1][0]).toContain("clr.client_id = $2");
    expect(mockQuery.mock.calls[1][0]).toContain("clr.status = $3");
  });

  it("PATCH /api/loyalty/grants/:id/redeem marca disponível como resgatado e bloqueia duplicidade", async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [] }) // expireOverdueGrants
      .mockResolvedValueOnce({ rows: [{ id: GRANT_ID, status: "available" }] })
      .mockResolvedValueOnce({ rows: [] }) // update
      .mockResolvedValueOnce({
        rows: [{ id: GRANT_ID, status: "redeemed", redeemed_at: "2026-12-19T13:00:00.000Z" }],
      });

    const res = await request(createTestApp()).patch(`/api/loyalty/grants/${GRANT_ID}/redeem`);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("redeemed");

    mockQuery
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: GRANT_ID, status: "redeemed" }] });
    const dup = await request(createTestApp()).patch(`/api/loyalty/grants/${GRANT_ID}/redeem`);
    expect(dup.status).toBe(409);
  });

  it("PATCH /api/loyalty/grants/:id/cancel cancela prêmio disponível e bloqueia se já resgatado", async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: GRANT_ID, status: "available" }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: GRANT_ID, status: "canceled" }] });

    const res = await request(createTestApp()).patch(`/api/loyalty/grants/${GRANT_ID}/cancel`);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("canceled");

    mockQuery
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: GRANT_ID, status: "redeemed" }] });
    const blocked = await request(createTestApp()).patch(`/api/loyalty/grants/${GRANT_ID}/cancel`);
    expect(blocked.status).toBe(409);
  });
});

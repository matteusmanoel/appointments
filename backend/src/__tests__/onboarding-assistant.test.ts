import { describe, it, expect } from "vitest";
import request from "supertest";
import { app } from "../app.js";
import {
  parsePhone,
  parseBarbers,
  parseServices,
  parseHours,
  toBusinessHours,
  deterministicTurn,
  llmTurn,
  emptyDraft,
  type ChatClient,
  type SetupDraft,
  type Stage,
} from "../lib/onboarding-assistant.js";

describe("parsers pt-BR", () => {
  it("parsePhone normaliza para DDI 55", () => {
    expect(parsePhone("(45) 98843-2998")).toBe("5545988432998");
    expect(parsePhone("+55 45 3333-2998")).toBe("554533332998");
    expect(parsePhone("5545988432998")).toBe("5545988432998");
    expect(parsePhone("12345")).toBeNull();
  });

  it("parseBarbers separa por vírgula e 'e'", () => {
    expect(parseBarbers("João, Pedro e Lucas")).toEqual(["João", "Pedro", "Lucas"]);
    expect(parseBarbers("os barbeiros são ana e ANA, bia")).toEqual(["Ana", "Bia"]);
  });

  it("parseServices lê nome, preço e duração", () => {
    expect(parseServices("Corte 40, Barba 30 30min")).toEqual([
      { name: "Corte", price: 40, duration_minutes: 30 },
      { name: "Barba", price: 30, duration_minutes: 30 },
    ]);
    expect(parseServices("Corte R$ 35,50 45 minutos")[0]).toEqual({ name: "Corte", price: 35.5, duration_minutes: 45 });
    expect(parseServices("usar padrão").map((s) => s.name)).toEqual(["Corte", "Barba", "Corte + Barba"]);
    expect(parseServices("blablabla")).toEqual([]);
  });

  it("parseHours entende faixas, listas e todos os dias", () => {
    expect(parseHours("seg a sáb 9h às 19h")).toEqual({
      days: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"],
      start: "09:00",
      end: "19:00",
    });
    expect(parseHours("segunda a sexta 08:00-18:00")).toMatchObject({ start: "08:00", end: "18:00" });
    expect(parseHours("todos os dias 10 às 20")?.days).toHaveLength(7);
    expect(parseHours("ter, qui e sab 9h30 às 17h")).toEqual({
      days: ["tuesday", "thursday", "saturday"],
      start: "09:30",
      end: "17:00",
    });
    expect(parseHours("19h às 9h seg a sex")).toBeNull();
    expect(parseHours("das 9 às 18")).toBeNull();
  });

  it("toBusinessHours gera o formato da rota de barbearias", () => {
    const bh = toBusinessHours({ days: ["monday", "friday"], start: "09:00", end: "18:00" });
    expect(bh.monday).toEqual({ start: "09:00", end: "18:00" });
    expect(bh.tuesday).toBeNull();
    expect(Object.keys(bh)).toHaveLength(7);
  });
});

describe("conversa determinística", () => {
  it("chega em review e depois done", () => {
    let draft: SetupDraft = emptyDraft();
    let stage: Stage = "whatsapp";
    const say = (m: string) => {
      const t = deterministicTurn(draft, stage, m);
      draft = t.draft;
      stage = t.stage;
      return t;
    };
    expect(say("").reply).toContain("WhatsApp");
    expect(say("abc").stage).toBe("whatsapp");
    expect(say("45 98843-2998").stage).toBe("barbers");
    expect(say("João e Pedro").stage).toBe("services");
    expect(say("Usar padrão").stage).toBe("hours");
    const r = say("seg a sáb 9h às 19h");
    expect(r.stage).toBe("review");
    expect(r.reply).toContain("Posso salvar?");
    expect(say("não").stage).toBe("review");
    expect(say("horário").stage).toBe("hours");
    say("todos os dias 10 às 20");
    const done = say("sim");
    expect(done.stage).toBe("done");
    expect(draft.barbers).toEqual(["João", "Pedro"]);
    const all = JSON.stringify(done).toLowerCase();
    expect(all).not.toMatch(/secret\u00e1ria|no\u002dshow/);
  });
});

const fakeClient = (content: string | null, fail = false): ChatClient => ({
  chat: {
    completions: {
      create: async () => {
        if (fail) throw new Error("boom");
        return { choices: [{ message: { content } }] };
      },
    },
  },
});

describe("llmTurn", () => {
  it("JSON inválido cai no guia determinístico", async () => {
    const r = await llmTurn(fakeClient("não é json"), emptyDraft(), "whatsapp", "45 98843-2998");
    expect(r.mode).toBe("guided");
    expect(r.stage).toBe("barbers");
  });

  it("erro de rede cai no guia", async () => {
    const r = await llmTurn(fakeClient(null, true), emptyDraft(), "whatsapp", "45 98843-2998");
    expect(r.mode).toBe("guided");
  });

  it("JSON válido passa direto", async () => {
    const out = {
      reply: "Anotei! Quem atende?",
      draft: { whatsapp: "5545988432998", barbers: [], services: [] },
      stage: "barbers",
    };
    const r = await llmTurn(fakeClient(JSON.stringify(out)), emptyDraft(), "whatsapp", "meu zap é 45 98843-2998");
    expect(r.mode).toBe("llm");
    expect(r.draft.whatsapp).toBe("5545988432998");
    expect(r.stage).toBe("barbers");
  });

  it("modelo não pode pular para done", async () => {
    const out = { reply: "ok", draft: { barbers: [], services: [] }, stage: "done" };
    const r = await llmTurn(fakeClient(JSON.stringify(out)), emptyDraft(), "whatsapp", "oi");
    expect(r.mode).toBe("guided");
  });
});

describe("rotas", () => {
  it("POST /api/onboarding/ai-chat sem JWT retorna 401", async () => {
    const res = await request(app).post("/api/onboarding/ai-chat").send({ message: "oi" });
    expect(res.status).toBe(401);
  });
});

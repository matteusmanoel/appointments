import { describe, expect, it } from "vitest";
import {
  resolveCheckServiceIds,
  resolveMultipleServicesFromText,
  resolveServiceFromText,
  servicePatchFromResolution,
  type CatalogService,
} from "../ai/booking-draft.js";
import { draftPatchFromTurn } from "../ai/conversation-intents.js";
import { understandTurn } from "../ai/agent/understanding.js";
import { orchestrate } from "../ai/agent/orchestrator.js";
import type { IntentType } from "../ai/agent/types.js";

// Catálogo real da barbearia "Testst" (produção, 18/12/2026).
const CORTE: CatalogService = { id: "11111111-1111-4111-8111-111111111111", name: "Corte", category: "corte", price: 45 };
const BARBA: CatalogService = { id: "22222222-2222-4222-8222-222222222222", name: "Barba", category: "barba", price: 30 };
const COMBO: CatalogService = { id: "33333333-3333-4333-8333-333333333333", name: "Corte + Barba", category: "combo", price: 70 };
const SOBRANCELHA: CatalogService = { id: "44444444-4444-4444-8444-444444444444", name: "Sobrancelha", category: "adicional", price: 15 };
const PEZINHO: CatalogService = { id: "55555555-5555-4555-8555-555555555555", name: "Pezinho/Acabamento", category: "adicional", price: 20 };
const HIDRATACAO: CatalogService = { id: "66666666-6666-4666-8666-666666666666", name: "Hidratação", category: "tratamento", price: 40 };
const PROD = [CORTE, BARBA, COMBO, SOBRANCELHA, PEZINHO, HIDRATACAO];
const NO_COMBO = [CORTE, BARBA, SOBRANCELHA, PEZINHO];

const ids = (list?: CatalogService[]) => (list ?? []).map((s) => s.id).sort();

describe("resolveServiceFromText — combo e vários serviços (bug 18/12 'só Barba')", () => {
  it("'corte e barba amanhã às 10' com combo no catálogo → Corte + Barba (nunca só Barba nem só Corte)", () => {
    const r = resolveServiceFromText("Quero agendar um corte e barba amanhã às 10", [CORTE, BARBA, COMBO, SOBRANCELHA]);
    expect(r.match?.id).toBe(COMBO.id);
    expect(r.matches).toBeUndefined();
    expect(resolveServiceFromText("Quero agendar um corte e barba amanhã às 10", PROD).match?.id).toBe(COMBO.id);
  });

  it("variações do combo: 'corte + barba', 'corte com barba', 'barba e corte', 'cabelo e barba', 'combo'", () => {
    for (const text of ["corte + barba sexta", "corte com barba", "quero barba e corte", "cabelo e barba amanhã", "o combo"]) {
      expect(resolveServiceFromText(text, PROD).match?.id, text).toBe(COMBO.id);
    }
  });

  it("sem combo no catálogo, 'corte e barba' devolve os dois serviços", () => {
    const r = resolveServiceFromText("Quero agendar um corte e barba amanhã às 10", [CORTE, BARBA]);
    expect(r.match).toBeUndefined();
    expect(ids(r.matches)).toEqual(ids([CORTE, BARBA]));
    expect(ids(resolveMultipleServicesFromText("Quero agendar um corte e barba amanhã às 10", [CORTE, BARBA]))).toEqual(
      ids([CORTE, BARBA]),
    );
  });

  it("'Quero corte e sobrancelha' → Corte e Sobrancelha", () => {
    const r = resolveServiceFromText("Quero corte e sobrancelha", PROD);
    expect(ids(r.matches)).toEqual(ids([CORTE, SOBRANCELHA]));
  });

  it("'barba e pezinho' → Barba e Pezinho/Acabamento", () => {
    expect(ids(resolveServiceFromText("barba e pezinho amanhã", PROD).matches)).toEqual(ids([BARBA, PEZINHO]));
  });

  it("'corte, barba e sobrancelha' → combo + sobrancelha com combo; os três sem combo", () => {
    expect(ids(resolveServiceFromText("corte, barba e sobrancelha", PROD).matches)).toEqual(ids([COMBO, SOBRANCELHA]));
    expect(ids(resolveServiceFromText("corte, barba e sobrancelha", NO_COMBO).matches)).toEqual(
      ids([CORTE, BARBA, SOBRANCELHA]),
    );
  });

  it("'Só a barba, sem corte' → Barba", () => {
    const r = resolveServiceFromText("Só a barba, sem corte", PROD);
    expect(r.match?.id).toBe(BARBA.id);
    expect(r.matches).toBeUndefined();
  });

  it("negação vence o nome curto: 'não o corte, só a barba' → Barba", () => {
    expect(resolveServiceFromText("não o corte, só a barba", PROD).match?.id).toBe(BARBA.id);
  });

  it("um serviço só continua resolvendo para ele", () => {
    expect(resolveServiceFromText("quero fazer a barba amanhã", PROD).match?.id).toBe(BARBA.id);
    expect(resolveServiceFromText("hidratação sexta às 9", PROD).match?.id).toBe(HIDRATACAO.id);
    expect(resolveServiceFromText("só o corte", PROD).match?.id).toBe(CORTE.id);
  });

  it("'corte ou barba?' não vira combo", () => {
    expect(resolveServiceFromText("vocês fazem corte ou barba?", PROD).match?.id).not.toBe(COMBO.id);
  });
});

describe("rascunho e tools preservam todos os service_ids", () => {
  it("servicePatchFromResolution soma preços e mantém todos os ids", () => {
    const patch = servicePatchFromResolution(resolveServiceFromText("Quero corte e sobrancelha", PROD));
    expect(patch?.service_ids?.slice().sort()).toEqual(ids([CORTE, SOBRANCELHA]));
    expect(patch?.service_name).toContain("Corte");
    expect(patch?.service_name).toContain("Sobrancelha");
    expect(patch?.total_price).toBe(60);
  });

  it("draftPatchFromTurn grava o combo para 'corte e barba'", () => {
    const { patch } = draftPatchFromTurn({
      text: "Quero agendar um corte e barba amanhã às 10",
      todayIso: "2026-12-18",
      services: PROD,
      barbers: [],
    });
    expect(patch.service_ids).toEqual([COMBO.id]);
    expect(patch.service_name).toBe("Corte + Barba");
  });

  it("draftPatchFromTurn grava os dois ids sem combo", () => {
    const { patch } = draftPatchFromTurn({
      text: "Quero agendar um corte e barba amanhã às 10",
      todayIso: "2026-12-18",
      services: [CORTE, BARBA],
      barbers: [],
    });
    expect(patch.service_ids?.slice().sort()).toEqual(ids([CORTE, BARBA]));
  });

  it("resolveCheckServiceIds usa todos os serviços nomeados no turno", () => {
    const r = resolveCheckServiceIds({
      namedMatchIds: [CORTE.id, SOBRANCELHA.id],
      namedAmbiguous: false,
      draftServiceIds: [BARBA.id],
    });
    expect(r).toEqual({ serviceIds: [CORTE.id, SOBRANCELHA.id] });
  });
});

describe("understandTurn / orchestrate", () => {
  const turn = (text: string, services = PROD) =>
    understandTurn({ text, todayIso: "2026-12-18", services, barbers: [], previousState: "idle" });
  const base = {
    previousTurnConfidence: undefined,
    hasActiveBookingDraft: false,
    pendingIntents: { intents: [] as IntentType[], offered: false },
    conversationState: "idle" as const,
  };

  it("'corte e barba amanhã às 10' → schedule com o combo", () => {
    const set = turn("Quero agendar um corte e barba amanhã às 10");
    expect(set.primary).toBe("schedule");
    expect(set.service).not.toBe("ambiguous");
    expect(set.service && set.service !== "ambiguous" ? set.service.ids : []).toEqual([COMBO.id]);
    expect(set.service && set.service !== "ambiguous" ? set.service.name : "").toBe("Corte + Barba");
  });

  it("sem combo: service.ids traz Corte e Barba", () => {
    const set = turn("Quero agendar um corte e barba amanhã às 10", [CORTE, BARBA]);
    const svc = set.service && set.service !== "ambiguous" ? set.service : null;
    expect(svc?.ids?.slice().sort()).toEqual(ids([CORTE, BARBA]));
  });

  it("'Mas eu pedi corte e barba' com agendamento existente → reschedule com check_availability, não unknown sem tools", () => {
    const set = turn("Mas eu pedi corte e barba");
    expect(set.service && set.service !== "ambiguous" ? set.service.ids : []).toEqual([COMBO.id]);
    expect(set.serviceCorrection).toBe(true);
    const routing = orchestrate({
      ...base,
      intentSet: set,
      hasUpcomingAppointment: true,
      carriedServiceIds: [BARBA.id],
    });
    expect(routing.primaryIntent).toBe("reschedule");
    expect(routing.allowedTools).toContain("check_availability");
    expect(routing.allowedTools).toContain("list_client_upcoming_appointments");
    expect(routing.allowedTools).toContain("list_services");
    expect(routing.serviceChangeOnUpcoming).toBe(true);
  });

  it("'Mas eu pedi corte e barba' sem agendamento segue o agendamento (schedule)", () => {
    const routing = orchestrate({
      ...base,
      intentSet: turn("Mas eu pedi corte e barba"),
      hasUpcomingAppointment: false,
      carriedClock: "10:00",
    });
    expect(routing.primaryIntent).toBe("schedule");
    expect(routing.allowedTools).toContain("check_availability");
  });
});

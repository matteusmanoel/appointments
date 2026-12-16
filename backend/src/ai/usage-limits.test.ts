import { describe, expect, it } from "vitest";
import { LIMITS } from "./usage-limits.js";

describe("limites de respostas de IA", () => {
  it("Essencial não tem atendente; Profissional 3000 e Premium 6000 por mês", () => {
    expect(LIMITS.essential).toBe(0);
    expect(LIMITS.pro).toBe(3000);
    expect(LIMITS.premium).toBe(6000);
  });
});
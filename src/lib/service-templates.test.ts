import { describe, expect, it } from "vitest";
import { SERVICE_TEMPLATES, templatesMissing } from "./service-templates";

describe("templates de serviço", () => {
  it("oferece os serviços comuns de barbearia", () => {
    expect(SERVICE_TEMPLATES.map((item) => item.name)).toEqual([
      "Corte",
      "Barba",
      "Corte + Barba",
      "Sobrancelha",
      "Pezinho/Acabamento",
      "Hidratação",
    ]);
    expect(SERVICE_TEMPLATES.every((item) => item.price > 0 && item.duration_minutes > 0)).toBe(true);
  });

  it("não devolve de novo um serviço que já existe, ignorando acento e maiúsculas", () => {
    const missing = templatesMissing(["corte", "  HIDRATAÇÃO  ", "Corte + barba"]);
    expect(missing.map((item) => item.name)).toEqual(["Barba", "Sobrancelha", "Pezinho/Acabamento"]);
  });

  it("a segunda aplicação, com a lista já completa, não cria nada", () => {
    const names = SERVICE_TEMPLATES.map((item) => item.name);
    expect(templatesMissing(names)).toEqual([]);
    expect(templatesMissing([...names, ...names])).toEqual([]);
  });
});

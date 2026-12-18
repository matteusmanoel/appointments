import { describe, expect, it } from "vitest";
import { resolveInitialAgendaView } from "./agenda-view";

describe("resolveInitialAgendaView", () => {
  it("padrão é o cronograma (grade), sem parâmetro", () => {
    expect(resolveInitialAgendaView(null)).toBe("grade");
    expect(resolveInitialAgendaView(undefined)).toBe("grade");
    expect(resolveInitialAgendaView("")).toBe("grade");
  });
  it("respeita ?view=lista e ?view=grade; valores inválidos caem na grade", () => {
    expect(resolveInitialAgendaView("lista")).toBe("lista");
    expect(resolveInitialAgendaView("grade")).toBe("grade");
    expect(resolveInitialAgendaView("xpto")).toBe("grade");
  });
});

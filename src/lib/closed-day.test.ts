import { describe, it, expect } from "vitest";
import { getClosedDayInfo, parseDateParam, closedDayMessage } from "./closed-day";

const hours = {
  monday: { start: "09:00", end: "18:00" },
  tuesday: null,
} as never;
const mon = new Date("2026-12-21T12:00:00"); // segunda
const tue = new Date("2026-12-22T12:00:00");
const closure = (o: object) => ({ closure_date: "2026-12-21", status: "closed" as const, start_time: null, end_time: null, reason: null, ...o });

describe("getClosedDayInfo", () => {
  it("aberto em dia com expediente", () => {
    expect(getClosedDayInfo(mon, hours, [])).toEqual({ closed: false });
  });
  it("fechado em dia da semana sem expediente", () => {
    expect(getClosedDayInfo(tue, hours, []).closed).toBe(true);
  });
  it("não afirma fechamento sem horários configurados", () => {
    expect(getClosedDayInfo(tue, undefined, undefined).closed).toBe(false);
    expect(getClosedDayInfo(tue, null, []).closed).toBe(false);
  });
  it("fechamento cadastrado com motivo", () => {
    const info = getClosedDayInfo(mon, hours, [closure({ reason: "Feriado" })]);
    expect(info).toEqual({ closed: true, reason: "Feriado" });
    expect(closedDayMessage(info)).toBe("Barbearia fechada neste dia — Motivo: Feriado");
  });
  it("fechamento sem motivo", () => {
    const info = getClosedDayInfo(mon, hours, [closure({})]);
    expect(closedDayMessage(info)).toBe("Barbearia fechada neste dia");
  });
  it("fechamento parcial com horário mantém aberto", () => {
    const c = closure({ status: "open_partial", start_time: "10:00", end_time: "12:00" });
    expect(getClosedDayInfo(mon, hours, [c]).closed).toBe(false);
    expect(getClosedDayInfo(tue, hours, [{ ...c, closure_date: "2026-12-22" }]).closed).toBe(false);
  });
});

describe("parseDateParam", () => {
  it("aceita data válida", () => {
    expect(parseDateParam("2026-12-21")?.getDate()).toBe(21);
  });
  it("rejeita formatos e datas inválidos", () => {
    expect(parseDateParam("21/12/2026")).toBeNull();
    expect(parseDateParam("2026-13-40")).toBeNull();
    expect(parseDateParam("2026-02-31")).toBeNull();
    expect(parseDateParam(null)).toBeNull();
  });
});

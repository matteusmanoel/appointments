import { describe, expect, it } from "vitest";
import {
  isPhoneAllowedForAi,
  normalizeAccessPhone,
  normalizeAccessPhoneList,
  phoneVariantsForMatch,
} from "../lib/ai-phone-access.js";

describe("normalizeAccessPhone", () => {
  it("remove espaços, parênteses, hífens e +55", () => {
    expect(normalizeAccessPhone("+55 (45) 98823-0845")).toBe("5545988230845");
    expect(normalizeAccessPhone("55 45 98823 0845")).toBe("5545988230845");
  });

  it("prefixa 55 em números nacionais de 10 ou 11 dígitos", () => {
    expect(normalizeAccessPhone("(45) 98823-0845")).toBe("5545988230845");
    expect(normalizeAccessPhone("45 8823-0845")).toBe("554588230845");
  });

  it("aceita JID do WhatsApp", () => {
    expect(normalizeAccessPhone("5545988230845@s.whatsapp.net")).toBe("5545988230845");
    expect(normalizeAccessPhone("554588230845:3@s.whatsapp.net")).toBe("554588230845");
  });

  it("descarta entradas curtas ou vazias", () => {
    expect(normalizeAccessPhone("")).toBeNull();
    expect(normalizeAccessPhone("abc")).toBeNull();
    expect(normalizeAccessPhone("1234567")).toBeNull();
    expect(normalizeAccessPhone(null)).toBeNull();
  });

  it("mantém outro DDI com 12+ dígitos como está", () => {
    expect(normalizeAccessPhone("+44 20 7946 0958")).toBe("442079460958");
  });
});

describe("normalizeAccessPhoneList", () => {
  it("deduplica preservando a ordem e descarta inválidos", () => {
    expect(
      normalizeAccessPhoneList([
        "+55 (45) 98823-0845",
        "45988230845",
        "123",
        "11 99999-0000",
        "5545988230845@s.whatsapp.net",
      ]),
    ).toEqual(["5545988230845", "5511999990000"]);
  });

  it("lista vazia/nula vira []", () => {
    expect(normalizeAccessPhoneList(null)).toEqual([]);
    expect(normalizeAccessPhoneList([])).toEqual([]);
  });
});

describe("phoneVariantsForMatch", () => {
  it("equivalência BR com e sem nono dígito", () => {
    const with9 = phoneVariantsForMatch("5545988230845");
    const without9 = phoneVariantsForMatch("554588230845");
    expect([...with9].some((v) => without9.has(v))).toBe(true);
    expect(with9.has("554588230845")).toBe(true);
    expect(without9.has("5545988230845")).toBe(true);
  });

  it("equivalência com e sem DDI", () => {
    expect(phoneVariantsForMatch("45988230845").has("5545988230845")).toBe(true);
  });
});

describe("isPhoneAllowedForAi", () => {
  const allowed = ["5545988230845"];

  it("modo all / nulo / indefinido libera todos", () => {
    expect(isPhoneAllowedForAi("5511999990000", { phone_access_mode: "all", allowed_phones: [] })).toEqual({ allowed: true });
    expect(isPhoneAllowedForAi("5511999990000", { phone_access_mode: null })).toEqual({ allowed: true });
    expect(isPhoneAllowedForAi("5511999990000", null)).toEqual({ allowed: true });
    expect(isPhoneAllowedForAi("5511999990000", {})).toEqual({ allowed: true });
  });

  it("allowlist: só libera números da lista", () => {
    expect(isPhoneAllowedForAi("5545988230845", { phone_access_mode: "allowlist", allowed_phones: allowed })).toEqual({ allowed: true });
    expect(isPhoneAllowedForAi("5511999990000", { phone_access_mode: "allowlist", allowed_phones: allowed })).toEqual({
      allowed: false,
      reason: "not_in_allowlist",
    });
  });

  it("allowlist: casa JID sem o nono dígito e formatos com máscara", () => {
    expect(isPhoneAllowedForAi("554588230845", { phone_access_mode: "allowlist", allowed_phones: allowed }).allowed).toBe(true);
    expect(isPhoneAllowedForAi("554588230845@s.whatsapp.net", { phone_access_mode: "allowlist", allowed_phones: allowed }).allowed).toBe(true);
    expect(
      isPhoneAllowedForAi("5545988230845", { phone_access_mode: "allowlist", allowed_phones: ["(45) 8823-0845"] }).allowed,
    ).toBe(true);
    expect(
      isPhoneAllowedForAi("45988230845", { phone_access_mode: "allowlist", allowed_phones: ["+55 45 8823-0845"] }).allowed,
    ).toBe(true);
  });

  it("allowlist vazia bloqueia todos", () => {
    expect(isPhoneAllowedForAi("5545988230845", { phone_access_mode: "allowlist", allowed_phones: [] })).toEqual({
      allowed: false,
      reason: "not_in_allowlist",
    });
    expect(isPhoneAllowedForAi("5545988230845", { phone_access_mode: "allowlist", allowed_phones: null })).toEqual({
      allowed: false,
      reason: "not_in_allowlist",
    });
  });

  it("blocklist: bloqueia números da lista (com equivalência do nono dígito) e libera o resto", () => {
    const blocked = ["554588230845"];
    expect(isPhoneAllowedForAi("5545988230845", { phone_access_mode: "blocklist", blocked_phones: blocked })).toEqual({
      allowed: false,
      reason: "in_blocklist",
    });
    expect(isPhoneAllowedForAi("(45) 8823-0845", { phone_access_mode: "blocklist", blocked_phones: blocked })).toEqual({
      allowed: false,
      reason: "in_blocklist",
    });
    expect(isPhoneAllowedForAi("5511999990000", { phone_access_mode: "blocklist", blocked_phones: blocked })).toEqual({ allowed: true });
    expect(isPhoneAllowedForAi("5545988230845", { phone_access_mode: "blocklist", blocked_phones: [] })).toEqual({ allowed: true });
  });

  it("allowlist ignora blocked_phones e blocklist ignora allowed_phones", () => {
    expect(
      isPhoneAllowedForAi("5545988230845", { phone_access_mode: "allowlist", allowed_phones: allowed, blocked_phones: allowed }).allowed,
    ).toBe(true);
    expect(
      isPhoneAllowedForAi("5511999990000", { phone_access_mode: "blocklist", allowed_phones: [], blocked_phones: [] }).allowed,
    ).toBe(true);
  });

  it("não confunde números de DDDs diferentes", () => {
    expect(
      isPhoneAllowedForAi("5541988230845", { phone_access_mode: "allowlist", allowed_phones: allowed }).allowed,
    ).toBe(false);
  });
});

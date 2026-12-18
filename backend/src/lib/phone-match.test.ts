import { describe, expect, it } from "vitest";
import { phoneForUazapiConnect } from "./phone-match.js";

describe("phoneForUazapiConnect", () => {
  it("prefixa 55 em número brasileiro de 11 dígitos (DDD 45 não vira Dinamarca)", () => {
    expect(phoneForUazapiConnect("45988230845")).toBe("5545988230845");
    expect(phoneForUazapiConnect("(45) 98823-0845")).toBe("5545988230845");
  });

  it("mantém o 55 quando o número já está internacional", () => {
    expect(phoneForUazapiConnect("5545988230845")).toBe("5545988230845");
    expect(phoneForUazapiConnect("+55 11 98888-7777")).toBe("5511988887777");
  });

  it("não prefixa 55 em outro DDI", () => {
    expect(phoneForUazapiConnect("447911123456")).toBe("447911123456");
  });

  it("ignora vazio e número curto demais", () => {
    expect(phoneForUazapiConnect("")).toBeUndefined();
    expect(phoneForUazapiConnect(undefined)).toBeUndefined();
    expect(phoneForUazapiConnect("12345")).toBeUndefined();
  });
});

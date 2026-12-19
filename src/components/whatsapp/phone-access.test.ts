import { describe, it, expect } from "vitest";
import { addPhone, formatPhoneChip, normalizePhone, sanitizePhoneList } from "./phone-access";

describe("phone-access", () => {
  it("normaliza com e sem DDI para dígitos com 55", () => {
    expect(normalizePhone("(45) 99999-9999")).toBe("5545999999999");
    expect(normalizePhone("+55 45 99999-9999")).toBe("5545999999999");
    expect(normalizePhone("4533334444")).toBe("554533334444");
  });
  it("rejeita números inválidos", () => {
    expect(normalizePhone("4599")).toBeNull();
    expect(normalizePhone("(45) 89999-9999")).toBeNull();
    expect(normalizePhone("")).toBeNull();
  });
  it("formata chip", () => {
    expect(formatPhoneChip("5545999999999")).toBe("(45) 99999-9999");
    expect(formatPhoneChip("554533334444")).toBe("(45) 3333-4444");
  });
  it("addPhone deduplica e valida", () => {
    const a = addPhone([], "(45) 99999-9999");
    expect(a.list).toEqual(["5545999999999"]);
    expect(addPhone(a.list, "45999999999").error).toBe("duplicate");
    expect(addPhone(a.list, "12").error).toBe("invalid");
  });
  it("sanitizePhoneList normaliza e deduplica", () => {
    expect(sanitizePhoneList(["45999999999", "5545999999999", "x"])).toEqual(["5545999999999"]);
    expect(sanitizePhoneList(undefined)).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { ALL_BARBERSHOPS, getBarbershopName, getDefaultBarbershopId, shouldAskBarbershop } from "./barbershop";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const profile = { barbershop_id: B, barbershops: [{ id: A, name: "Centro" }, { id: B, name: "Bairro" }] };

describe("getDefaultBarbershopId", () => {
  it("usa a filial selecionada quando válida", () => {
    expect(getDefaultBarbershopId(A, profile)).toBe(A);
  });

  it("ignora 'Todas as filiais' e cai na filial ativa do perfil", () => {
    expect(getDefaultBarbershopId(ALL_BARBERSHOPS, profile)).toBe(B);
  });

  it("ignora seleção que não existe na lista", () => {
    expect(getDefaultBarbershopId("33333333-3333-4333-8333-333333333333", profile)).toBe(B);
  });

  it("cai na primeira filial quando o perfil não tem filial ativa", () => {
    expect(getDefaultBarbershopId(null, { barbershop_id: "", barbershops: profile.barbershops })).toBe(A);
  });

  it("retorna vazio sem perfil", () => {
    expect(getDefaultBarbershopId(undefined, null)).toBe("");
  });
});

describe("shouldAskBarbershop", () => {
  it("só pergunta a filial em 'Todas as filiais' com mais de uma filial", () => {
    expect(shouldAskBarbershop(ALL_BARBERSHOPS, profile)).toBe(true);
    expect(shouldAskBarbershop(null, profile)).toBe(false);
    expect(shouldAskBarbershop(ALL_BARBERSHOPS, { barbershop_id: A, barbershops: [{ id: A }] })).toBe(false);
  });
});

describe("getBarbershopName", () => {
  it("resolve o nome da filial", () => {
    expect(getBarbershopName(profile, A)).toBe("Centro");
    expect(getBarbershopName(profile, "")).toBe("");
  });
});

import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api";
import {
  bookingErrorMessage,
  isSlotUnavailableError,
  slotUnavailableNotice,
  validatePublicPhone,
} from "./public-booking-errors";

describe("validatePublicPhone", () => {
  it("aceita celular e fixo BR, com ou sem 55", () => {
    expect(validatePublicPhone("(45) 99999-8888")).toBe("");
    expect(validatePublicPhone("(45) 3333-4444")).toBe("");
    expect(validatePublicPhone("+55 45 99999-8888")).toBe("");
  });

  it("recusa o que o backend recusa", () => {
    expect(validatePublicPhone("")).toBe("Telefone é obrigatório");
    expect(validatePublicPhone("(45) 89999-8888")).toMatch(/começar com 9/);
    expect(validatePublicPhone("(05) 9999-8888")).toMatch(/DDD/);
    expect(validatePublicPhone("(11) 1111-1111")).toBe("Telefone inválido");
    expect(validatePublicPhone("4599998888777")).toMatch(/DDD \+ número/);
  });
});

describe("erros do envio público", () => {
  it("trata dia fechado e fora do expediente como horário indisponível", () => {
    const closed = new ApiError("Barbearia fechada nesta data", 400);
    expect(isSlotUnavailableError(closed)).toBe(true);
    expect(slotUnavailableNotice(closed)).toMatch(/fechada nesse dia/);
    expect(isSlotUnavailableError(new ApiError("Horário fora do expediente do barbeiro", 400))).toBe(true);
    expect(isSlotUnavailableError(new ApiError("Horário já ocupado para este barbeiro", 409))).toBe(true);
    expect(isSlotUnavailableError(new ApiError("Serviço não encontrado", 404))).toBe(false);
  });

  it("não mostra 'Invalid body' cru", () => {
    const err = new ApiError("Invalid body", 400, {
      details: { fieldErrors: { client_phone: ["Telefone inválido: DDD inválido"] } },
    });
    expect(bookingErrorMessage(err)).toBe("Telefone inválido: DDD inválido");
    expect(bookingErrorMessage(new ApiError("Invalid body", 400))).toMatch(/Confira os dados/);
  });
});

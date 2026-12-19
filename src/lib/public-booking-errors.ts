import { isSlotConflictError } from "@/lib/slots";

/**
 * Espelha `parsePublicPhone` do backend (backend/src/lib/phone-validate.ts).
 * Sem isso, um telefone que o front aceitava (só checava 10+ dígitos) voltava 400
 * "Invalid body" do POST público e o agendamento nunca chegava na tela de confirmação.
 * Retorna "" quando válido ou a mensagem de erro em pt-BR.
 */
export function validatePublicPhone(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "Telefone é obrigatório";
  if (trimmed.length > 25 || !/^\+?[\d\s().-]+$/.test(trimmed)) {
    return "Telefone inválido: use apenas números, com DDD";
  }
  const hasPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  if (/^(\d)\1+$/.test(digits)) return "Telefone inválido";
  const isBr = !hasPlus || digits.startsWith("55");
  if (!isBr) {
    return digits.length < 8 || digits.length > 15 ? "Telefone inválido" : "";
  }
  let national = digits;
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) national = digits.slice(2);
  if (national.length !== 10 && national.length !== 11) {
    return "Informe DDD + número (ex.: (45) 99999-9999)";
  }
  const ddd = Number(national.slice(0, 2));
  if (ddd < 11 || ddd > 99) return "DDD inválido";
  const first = national.charAt(2);
  if (national.length === 11 && first !== "9") return "Celular deve começar com 9 depois do DDD";
  if (national.length === 10 && !/[2-9]/.test(first)) return "Telefone inválido";
  return "";
}

/**
 * Erros 400 do backend que significam "esse horário não dá" (dia fechado, fora do expediente,
 * intervalo de indisponibilidade, horário que já passou). O link público não recebe os fechamentos
 * da barbearia, então esses casos só aparecem no envio: o cliente precisa voltar para escolher outro horário.
 */
const SLOT_UNAVAILABLE_PATTERN =
  /fechada nesta data|n[ãa]o abre neste dia|fora do expediente|intervalo de indisponibilidade|n[ãa]o pode ser no passado|n[ãa]o est[áa] mais dispon[íi]vel/i;

export function isSlotUnavailableError(err: unknown): boolean {
  if (isSlotConflictError(err)) return true;
  const msg = err instanceof Error ? err.message : "";
  return SLOT_UNAVAILABLE_PATTERN.test(msg);
}

/** Aviso mostrado no passo de horário depois que o envio foi recusado por causa do horário. */
export function slotUnavailableNotice(err: unknown): string {
  const msg = err instanceof Error ? err.message : "";
  if (/fechada nesta data|n[ãa]o abre neste dia/i.test(msg)) {
    return "A barbearia está fechada nesse dia. Escolha outra data.";
  }
  if (/fora do expediente|intervalo de indisponibilidade/i.test(msg)) {
    return "Esse horário não está disponível. Escolha outro horário abaixo.";
  }
  if (/passado/i.test(msg)) return "Esse horário já passou. Escolha outro horário abaixo.";
  return "Esse horário acabou de ser ocupado por outra pessoa. Escolha outro horário abaixo.";
}

type ZodFlatten = { fieldErrors?: Record<string, string[] | undefined>; formErrors?: string[] };

/** Mensagem legível para erros do envio (nunca "Invalid body" cru). */
export function bookingErrorMessage(err: unknown): string {
  if (!(err instanceof Error)) return "Não foi possível agendar. Tente novamente.";
  const data = (err as { data?: { details?: ZodFlatten } }).data;
  const fieldErrors = data?.details?.fieldErrors;
  if (fieldErrors) {
    if (fieldErrors.client_phone?.[0]) return fieldErrors.client_phone[0];
    if (fieldErrors.client_name?.[0]) return "Informe seu nome.";
    return "Confira os dados do agendamento e tente novamente.";
  }
  if (/^invalid body$/i.test(err.message)) return "Confira os dados do agendamento e tente novamente.";
  return err.message || "Não foi possível agendar. Tente novamente.";
}

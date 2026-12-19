/**
 * Helpers da lista de números que a IA pode (ou não) atender.
 * Formato armazenado: somente dígitos com DDI 55 (ex.: 5545999999999), 12 ou 13 dígitos.
 */

/** Retorna dígitos nacionais (DDD + número, 10 ou 11 dígitos) ou null se inválido. */
export function nationalPhoneDigits(value: string): string | null {
  const digits = value.replace(/\D/g, "");
  const national = (digits.length === 12 || digits.length === 13) && digits.startsWith("55") ? digits.slice(2) : digits;
  if (national.length !== 10 && national.length !== 11) return null;
  if (national.startsWith("0") || national[0] === "0") return null;
  if (national.length === 11 && national[2] !== "9") return null;
  return national;
}

/** Normaliza para dígitos com DDI 55, ou null se inválido. */
export function normalizePhone(value: string): string | null {
  const n = nationalPhoneDigits(value);
  return n ? `55${n}` : null;
}

/** Formata para exibição: (45) 99999-9999. */
export function formatPhoneChip(stored: string): string {
  const n = nationalPhoneDigits(stored);
  if (!n) return stored;
  return n.length === 11 ? `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}` : `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}`;
}

/** Adiciona um número normalizado sem duplicar. */
export function addPhone(list: string[], value: string): { list: string[]; error?: "invalid" | "duplicate" } {
  const n = normalizePhone(value);
  if (!n) return { list, error: "invalid" };
  if (list.includes(n)) return { list, error: "duplicate" };
  return { list: [...list, n] };
}

/** Normaliza e deduplica uma lista vinda da API. */
export function sanitizePhoneList(list: string[] | null | undefined): string[] {
  const out: string[] = [];
  for (const v of list ?? []) {
    const n = normalizePhone(String(v));
    if (n && !out.includes(n)) out.push(n);
  }
  return out;
}

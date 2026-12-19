/**
 * Devolve o nome de contato do WhatsApp se ele for utilizável como nome de cliente,
 * ou null quando vazio, uma URL ou apenas um número de telefone (dígitos e símbolos).
 */
export function getValidWhatsappName(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.trim();
  if (!name) return null;
  if (/^https?:\/\//i.test(name)) return null;
  if (!/\p{L}/u.test(name)) return null; // sem letras: só dígitos/símbolos (ex.: "+55 (45) 99999-0000")
  return name;
}

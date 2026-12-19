/**
 * Formata um número para exibição, removendo o DDI 55 se presente (12/13 dígitos → 10/11 BR).
 * Celular: (45) 99999-0002 · Fixo: (45) 3333-4444. Fora do padrão BR: devolve o valor original.
 * Use em contextos de leitura/exibição. Para edição use formatPhoneBR diretamente.
 */
export function formatPhoneDisplay(phone: string | null | undefined): string {
  const raw = phone ?? "";
  const digits = raw.replace(/\D/g, "");
  // Número internacional explícito (+DDI diferente de 55): exibe como veio.
  if (raw.trim().startsWith("+") && !digits.startsWith("55")) return raw.trim();
  const br =
    (digits.length === 13 || digits.length === 12) && digits.startsWith("55") ? digits.slice(2) : digits;
  if (br.length === 11) return `(${br.slice(0, 2)}) ${br.slice(2, 7)}-${br.slice(7)}`;
  if (br.length === 10) return `(${br.slice(0, 2)}) ${br.slice(2, 6)}-${br.slice(6)}`;
  return raw.trim();
}

/**
 * Formata apenas dígitos como telefone BR: (11) 98765-4321 ou (11) 3456-7890
 */
export function formatPhoneBR(digits: string): string {
  const d = digits.replace(/\D/g, "").slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : "";
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

const BR_PHONE_TYPING = /^[\d\s()\-]*$/;

/**
 * Máscara de digitação. Até 11 dígitos, formato brasileiro.
 * Acima disso, ou se o usuário sair do padrão ( + , letras), não formata e não corta.
 */
export function formatPhoneAsTyped(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (!BR_PHONE_TYPING.test(raw)) return raw;
  if (digits.length > 11) return digits;
  return formatPhoneBR(digits);
}

/**
 * Máscara de edição que preserva o DDI.
 * +55 (45) 98823-0845, outro país como +54911..., ou (45) 98823-0845 enquanto só há o nacional.
 */
export function formatPhoneEditable(digits: string): string {
  const d = digits.replace(/\D/g, "").slice(0, 15);
  if (!d) return "";
  if (d.startsWith("55")) {
    const n = d.slice(2);
    if (!n) return "+55 ";
    if (n.length <= 2) return `+55 (${n}`;
    if (n.length <= 6) return `+55 (${n.slice(0, 2)}) ${n.slice(2)}`;
    if (n.length <= 10) return `+55 (${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}`;
    return `+55 (${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7, 11)}`;
  }
  if (d.length > 11) return `+${d}`;
  return formatPhoneBR(d);
}

/**
 * Retorna só os dígitos do telefone (para salvar/validar)
 */
export function parsePhoneBR(value: string): string {
  return value.replace(/\D/g, "");
}

/**
 * Dígitos para parear no WhatsApp. Nacional de 10 ou 11 dígitos ganha o DDI 55.
 * Sem o 55, o DDD 45 é lido como Dinamarca e o código de pareamento falha.
 */
export function toBrazilInternationalDigits(raw: string | null | undefined): string {
  const digits = (raw ?? "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) return digits;
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

/** Formata dígitos como CNPJ: XX.XXX.XXX/XXXX-XX */
export function formatCNPJ(digits: string): string {
  const d = digits.replace(/\D/g, "").slice(0, 14);
  if (d.length <= 2) return d;
  if (d.length <= 5) return `${d.slice(0, 2)}.${d.slice(2)}`;
  if (d.length <= 8) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5)}`;
  if (d.length <= 12) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8)}`;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

/** Retorna só os dígitos do CNPJ */
export function parseCNPJ(value: string): string {
  return value.replace(/\D/g, "");
}

/**
 * Formata número como moeda BR para exibição: 1.234,56
 */
export function formatCurrencyBR(value: number): string {
  if (value === undefined || value === null || Number.isNaN(value)) return "";
  const fixed = Math.round(value * 100) / 100;
  return fixed.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * A partir dos dígitos digitados (centavos), retorna o valor em reais.
 * Ex: "123456" -> 1234.56
 */
export function parseCurrencyDigitsToNumber(digits: string): number {
  const d = digits.replace(/\D/g, "");
  if (d.length === 0) return 0;
  return Number(d) / 100;
}

/**
 * Formata string de dígitos como exibição de moeda BR (ex: "123456" -> "1.234,56")
 */
export function formatCurrencyDigits(digits: string): string {
  const d = digits.replace(/\D/g, "");
  if (d.length === 0) return "";
  const intPart = d.slice(0, -2) || "0";
  const decPart = d.slice(-2).padStart(2, "0");
  const formatted = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${formatted},${decPart}`;
}

/**
 * De um valor em reais (number), retorna a string de dígitos (centavos) para edição.
 */
export function numberToCurrencyDigits(value: number): string {
  if (value === undefined || value === null || Number.isNaN(value)) return "";
  return Math.round(value * 100).toString();
}

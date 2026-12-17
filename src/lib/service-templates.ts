export const SERVICE_CATEGORIES = ["corte", "combo", "barba", "adicional", "tratamento"] as const;

export type ServiceCategory = (typeof SERVICE_CATEGORIES)[number];

export const SERVICE_CATEGORY_LABELS: Record<ServiceCategory, string> = {
  corte: "Corte",
  combo: "Combo",
  barba: "Barba",
  adicional: "Adicional",
  tratamento: "Tratamento",
};

/** O atendente usa a categoria; a página pública e os relatórios não. */
export const SERVICE_CATEGORY_HELP =
  "O atendente usa a categoria para distinguir combo de corte simples. A página de agendamento e os relatórios não mostram esse campo.";

export const LOYALTY_POINTS_HELP =
  "Fidelidade: pontos que o cliente ganha ao concluir este serviço e pode trocar num resgate.";

export type ServiceTemplate = {
  name: string;
  category: ServiceCategory;
  duration_minutes: number;
  price: number;
};

/** Preços e durações sugeridos. O dono ajusta depois. */
export const SERVICE_TEMPLATES: ServiceTemplate[] = [
  { name: "Corte", category: "corte", duration_minutes: 30, price: 45 },
  { name: "Barba", category: "barba", duration_minutes: 20, price: 30 },
  { name: "Corte + Barba", category: "combo", duration_minutes: 50, price: 70 },
  { name: "Sobrancelha", category: "adicional", duration_minutes: 10, price: 15 },
  { name: "Pezinho/Acabamento", category: "adicional", duration_minutes: 15, price: 20 },
  { name: "Hidratação", category: "tratamento", duration_minutes: 30, price: 40 },
];

export function foldServiceName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

/** Templates cujo nome ainda não existe (ignora acento, maiúsculas e espaços duplicados). */
export function templatesMissing(
  existingNames: string[],
  templates: ServiceTemplate[] = SERVICE_TEMPLATES,
): ServiceTemplate[] {
  const have = new Set(existingNames.map(foldServiceName));
  return templates.filter((template) => !have.has(foldServiceName(template.name)));
}

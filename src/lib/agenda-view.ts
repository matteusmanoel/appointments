export type AgendaView = "grade" | "lista";

/**
 * View inicial da Agenda. O padrão é sempre o cronograma (grade de horários por profissional),
 * em mobile e desktop; a lista só abre quando pedida explicitamente via `?view=lista`.
 */
export function resolveInitialAgendaView(viewParam: string | null | undefined): AgendaView {
  return viewParam === "lista" ? "lista" : "grade";
}

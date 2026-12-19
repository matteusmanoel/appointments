/** Valor especial do seletor de unidade que representa "Todas as filiais". */
export const ALL_BARBERSHOPS = "__all__";

type BarbershopRef = { id: string; name?: string | null };
type ProfileLike = {
  barbershop_id?: string | null;
  barbershops?: BarbershopRef[] | null;
} | null | undefined;

/**
 * Filial padrão para formulários de criação.
 * 1. `selectedBarbershopId`, se definido, diferente de "Todas as filiais" e presente na lista;
 * 2. senão a filial ativa do perfil (`profile.barbershop_id`);
 * 3. senão a primeira filial da lista (ou "").
 */
export function getDefaultBarbershopId(
  selectedBarbershopId: string | null | undefined,
  profile: ProfileLike,
): string {
  const list = profile?.barbershops ?? [];
  if (
    selectedBarbershopId &&
    selectedBarbershopId !== ALL_BARBERSHOPS &&
    (list.length === 0 || list.some((b) => b.id === selectedBarbershopId))
  ) {
    return selectedBarbershopId;
  }
  if (profile?.barbershop_id) return profile.barbershop_id;
  return list[0]?.id ?? "";
}

/**
 * A etapa/campo "Filial" só faz sentido quando o usuário está vendo "Todas as filiais"
 * (o backend usa a filial ativa nos demais casos) e existe mais de uma filial para escolher.
 */
export function shouldAskBarbershop(
  selectedScope: string | null | undefined,
  profile: ProfileLike,
): boolean {
  return selectedScope === ALL_BARBERSHOPS && (profile?.barbershops?.length ?? 0) > 1;
}

/** Nome da filial para resumos ("Unidade" quando sem nome). */
export function getBarbershopName(profile: ProfileLike, id: string | null | undefined): string {
  if (!id) return "";
  return profile?.barbershops?.find((b) => b.id === id)?.name || "Unidade";
}

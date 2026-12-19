/**
 * Fragmentos SQL para trazer a foto (e o id) do cliente a partir de um telefone, quando a tabela
 * de origem não tem client_id (fila de espera, lembretes, feed).
 *
 * Antes, o feed comparava regexp_replace(c.phone) = ANY(ARRAY[...]) dentro de um LATERAL, o que
 * impedia uso de índice e varria os clientes da barbearia para cada linha. Aqui a comparação é
 * feita sobre regexp_replace(...) em ambos os lados, que casa com o índice de expressão
 * idx_clients_shop_phone_digits (barbershop_id, regexp_replace(phone, '[^0-9]', '', 'g')).
 *
 * Variantes consideradas: dígitos como estão, com/sem DDI 55.
 */
export function phoneDigitsVariantsSql(phoneExpr: string): string {
  const d = `regexp_replace(COALESCE(${phoneExpr}, ''), '[^0-9]', '', 'g')`;
  return `ARRAY[
    ${d},
    CASE WHEN ${d} LIKE '55%' THEN substring(${d} FROM 3) ELSE '55' || ${d} END
  ]`;
}

/**
 * LEFT JOIN LATERAL que devolve cl.id, cl.photo_url (e nome) do cliente da mesma barbearia.
 * @param shopExpr coluna da barbearia (ex.: "w.barbershop_id")
 * @param phoneExpr coluna do telefone (ex.: "w.client_phone")
 */
export function clientByPhoneLateralSql(shopExpr: string, phoneExpr: string, alias = "cl"): string {
  return `LEFT JOIN LATERAL (
         SELECT c.id, c.photo_url, c.name, c.whatsapp_contact_name, c.name_confirmed
         FROM public.clients c
         WHERE c.barbershop_id = ${shopExpr}
           AND ${phoneExpr} IS NOT NULL
           AND regexp_replace(c.phone, '[^0-9]', '', 'g') = ANY (${phoneDigitsVariantsSql(phoneExpr)})
         ORDER BY c.updated_at DESC
         LIMIT 1
       ) ${alias} ON true`;
}

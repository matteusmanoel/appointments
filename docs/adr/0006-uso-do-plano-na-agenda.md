# ADR 0006 — Uso do plano na agenda

## Status

Aceito em 2026-11-22. Fase A do clube de assinatura (`docs/CLUBE_ASSINATURA_PLANO.md`).

## Contexto

Planos, assinaturas e cobrança por ciclo já existiam (ADR 0003). O plano não era usado na
agenda: `service_ids` e `max_visits` não eram lidos, e o assinante pagava o preço cheio.

## Decisão

**Cota por serviço.** O plano lista serviços em `barbershop_plan_items`, cada um com
`quantity_per_cycle`; NULL quer dizer ilimitado. A migração copiou `service_ids` dando a
cada serviço a quantidade de `max_visits`. As duas colunas antigas deixam de ser lidas.

**Ciclo de uso.** Vai de um vencimento ao seguinte: `[vencimento, próximo vencimento)`,
derivado de `next_billing_date` e do `billing_cycle`. A cobrança com vencimento em D paga o
ciclo que começa em D.

**Cobertura.** O item é coberto quando há assinatura ativa, iniciada até a data do
atendimento, cujo plano lista o serviço, com saldo no ciclo da data do atendimento. Com mais
de uma assinatura, vale a mais antiga que ainda tenha saldo.

**O que consome cota.** Agendamento em qualquer status, exceto `cancelled`. Cancelar devolve a
cota. A falta (`no_show`) consome: o horário ficou reservado para o cliente.

**Inadimplência.** Com cobrança em aberto (`pending` ou `sent`, as que o painel lista em
Cobranças) vencida há 10 dias ou mais, o benefício fica suspenso. O atendimento sai pelo preço
normal e a IA diz o motivo. A suspensão é derivada: `client_plan_subscriptions.status` não
muda. Ela acaba quando o operador dá baixa na cobrança.

**Preço e comissão.** O item coberto grava `price = 0`, `list_price` com o preço de tabela,
`covered_by_plan` e `plan_subscription_id`. A comissão é o percentual do barbeiro sobre a soma
dos preços de tabela, coberto ou não.

**Dono único da regra.** `backend/src/agenda/plan-coverage.ts`. Painel, `/tools` e IA chamam
`applyPlanCoverage` na mesma transação que cria ou remarca. A cota é serializada por cliente com
`pg_advisory_xact_lock` até o COMMIT. O resumo da IA usa `previewPlanCoverage` através de
`check_availability` com `client_phone`. A frase sobre o plano é Texto de ação fixo
(`composePlanCoverageLine`), nunca gerada pelo modelo.

**Só canal identificado dá cobertura.** Painel (operador), IA (telefone de quem escreve no
WhatsApp) e `/tools` (chave de API) aplicam o plano. O link público não prova que quem digita o
telefone é o assinante, então o agendamento criado por ele sai sem plano. A remarcação pelo token
só mantém ou tira uma cobertura que já existia (`allowNewCoverage: false`). O operador pode
aplicar o plano depois, trocando os serviços ou a data no painel.

**Momento da decisão.** A cobertura é decidida ao criar, remarcar, trocar serviços ou reativar.
Pagar ou atrasar depois não muda agendamentos já gravados. Preço digitado pelo operador no
painel prevalece sobre a cobertura.

## Consequências

- Agendamento de quem não é assinante não muda: preço e comissão seguem como gravados.
- Mudar a cota de um plano vale para os próximos agendamentos.
- Assinante que agenda pelo link público vê o preço cheio. O plano vale pelo WhatsApp ou pelo
  painel.
- Cartão recorrente (Stripe Connect) é a fase B. Ela vai mudar a origem do "pago", mas não esta
  regra.

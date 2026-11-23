# Clube de assinatura: plano de implementação

Plano de 2026-11-22. Vem da matriz em `docs/BENCHMARK_APPBARBER.md`, onde o
clube de assinatura é uma das P1.

## O que já existe

- **Planos:** tabela `barbershop_plans` com nome, descrição, `service_ids`,
  preço, `billing_cycle` (mensal, trimestral ou anual), `max_visits` e
  `is_active`. Há CRUD em `backend/src/routes/plans.ts` e
  `src/components/plans/PlanFormModal.tsx`.
- **Assinaturas:** tabela `client_plan_subscriptions` com status (`active`,
  `suspended`, `cancelled`), dia de cobrança, próxima cobrança e
  `auto_billing`. O vínculo é feito no painel (`SubscriptionTable.tsx`) e
  também pela IA (`backend/src/ai/tools.ts`, que assina o cliente pelo
  WhatsApp e gera o feed `plan_requested`).
- **Cobranças:** tabela `plan_pix_charges`, uma por vencimento, com os status
  `pending`, `sent`, `paid`, `failed`, `skipped`, `overdue_1` e `overdue_2`.
  O ciclo roda em `backend/src/outbound/plan-billing.ts`. O envio usa o PIX da
  barbearia, é manual por padrão e automático quando o cliente tem
  `auto_billing` (vencimento e 10º dia). A baixa é feita pelo operador, que
  registra `paid_method` como `cash` ou `pix`. Tudo segue a ADR 0003: teto de
  50 envios por dia e nada é enviado sem o operador ou sem o automático ligado.

## O que falta

O plano **não é usado** na agenda. `service_ids` e `max_visits` não são lidos
quando um agendamento é criado. O atendimento do assinante sai com preço
cheio, e a IA não sabe o saldo do cliente.

## Decisões (tomadas pelo dono em 2026-11-22)

1. **Cota por serviço:** cada plano lista os serviços com uma quantidade por
   ciclo (ex.: 2 cortes + 2 barbas). Cada serviço pode ser ilimitado.
2. **Inadimplência:** se a cobrança do ciclo seguir em aberto **10 dias depois
   do vencimento**, o benefício fica suspenso. O atendimento sai com preço
   normal e a IA avisa o cliente. O benefício volta quando o operador dá baixa
   ou quando o pagamento por cartão é confirmado.
3. **Comissão:** num atendimento coberto pelo plano, a comissão é o mesmo
   percentual do serviço **aplicado ao preço de tabela**, não ao preço zero.
4. **Cartão recorrente via Stripe Connect:** entra, mas como **fase B**,
   depois da fase A.

## Fase A: uso do plano (um PR)

### Dados
- Nova tabela `barbershop_plan_items (plan_id, service_id, quantity_per_cycle
  int NULL)`, onde NULL quer dizer ilimitado. A migração copia os
  `service_ids` atuais. Para `max_visits`, a regra precisa ser decidida e
  documentada na migração: a sugestão é cada item herdar `max_visits` como
  quantidade, ou NULL se ele for nulo. Depois disso `service_ids` e
  `max_visits` deixam de ser lidos. Remover as colunas numa migração posterior,
  depois de conferir os consumidores (inclusive `tools.ts` e
  `seed-golden-lab.ts`).
- Em `appointment_services` ou `appointments` (escolher no ponto em que o
  serviço é cobrado), guardar `plan_subscription_id`, `list_price` e
  `covered_by_plan boolean`. O preço cobrado do item coberto é 0, e o preço de
  tabela fica preservado para a comissão e os relatórios.
- **Ciclo de uso:** o período entre o vencimento anterior e o próximo
  (`next_billing_date`). O saldo é a quantidade do item menos os atendimentos
  cobertos no ciclo com status diferente de `cancelled`. `no_show` consome
  cota; registrar a regra num ADR curto, porque é uma decisão de negócio.

### Regras
- Um único dono da regra: um módulo, por exemplo `backend/src/agenda/plan-coverage.ts`,
  que responde, para cliente, serviço e data, se está coberto, o saldo
  restante e o motivo quando não está (sem plano, serviço fora do plano, cota
  esgotada ou suspenso por inadimplência). O painel, o link público e a IA usam
  esse módulo. Nenhum deles recalcula a regra por conta própria.
- **Suspensão:** com cobrança do ciclo em aberto há 10 dias ou mais do
  vencimento, a cobertura é `suspended_overdue`. A suspensão é **derivada**:
  ela não muda `client_plan_subscriptions.status`, que continua significando o
  que o operador decidiu.
- **Remarcação e cancelamento:** cancelar devolve a cota. Remarcar para outro
  ciclo recalcula a cobertura nesse ciclo.
- **Comissão:** `commission_amount` = percentual do serviço × `list_price`
  quando o item é coberto. Sem mudança para itens avulsos.

### IA (WhatsApp)
- Uma ferramenta, ou um campo nas existentes, que devolve a cobertura do
  cliente. Exemplos: "Seu plano cobre este corte (resta 1 este mês)" e "Seu
  plano está com a mensalidade em aberto; o corte sai por R$ X".
- Pela regra dos "Textos de ação" em `CONTEXT.md`, a frase sobre cobertura e
  saldo é **texto fixo** a partir do fato decidido, nunca gerada pelo modelo.
- Cenários golden no simulador (`backend/src/ai/simulator/golden`): assinante
  com saldo, sem saldo, serviço fora do plano, suspenso por inadimplência e
  remarcação entre ciclos.

### Painel
- **Formulário do plano:** lista de serviços com quantidade, ou ilimitado.
- **Agendamento e drawer do cliente:** selo "Plano", saldo do ciclo e preço
  R$ 0,00, com o preço de tabela riscado.
- **Relatório do clube:** assinantes ativos, novos e cancelados no período,
  receita recorrente (soma dos planos ativos normalizada por mês), cobranças
  em aberto e vencidas, uso médio da cota por plano e comissão de
  atendimentos cobertos.

### Testes
- Unidade do `plan-coverage` (todas as razões), rotas e isolamento por tenant
  (seguir `tenant-idor.test.ts`), golden da IA e e2e do formulário do plano.

## Fase B: cartão recorrente via Stripe Connect (um PR depois da fase A)

**Antes de codar:**
- Carregar as skills `stripe:connect-recommend` e `stripe:stripe-best-practices`.
- Confirmar que o Stripe Connect atende uma plataforma brasileira com contas
  conectadas no Brasil, e em quais condições.
- Escrever um ADR com: tipo de conta conectada, cobrança direta na conta da
  barbearia, quem paga as taxas, se a NavalhIA cobra `application_fee` e
  quanto, onboarding/KYC da barbearia e os eventos de webhook.
- **A taxa da plataforma e qualquer custo são decisões do dono.**

**Escopo previsto:**
- Onboarding da barbearia no Connect, no painel em Integrações, com status da
  conta conectada.
- O plano ganha opção de cobrança "PIX (manual)" ou "Cartão (automático)". No
  cartão, a NavalhIA cria um Product/Price e uma Subscription na conta
  conectada. O link de pagamento vai ao cliente pelo WhatsApp como Texto de
  ação, e o envio entra no teto da ADR 0003.
- Webhooks de Connect (`invoice.paid`, `invoice.payment_failed`,
  `customer.subscription.deleted`, `account.updated`) atualizam a cobrança do
  ciclo. Generalizar `plan_pix_charges` (ou criar `plan_charges`) com
  `method` (`pix`, `cash` ou `card`) e `stripe_invoice_id`. Fazer isso sem
  quebrar a regra de uma cobrança viva por vencimento.
- Webhook secret próprio para os eventos de Connect, separado do
  `STRIPE_WEBHOOK_SECRET` do billing da NavalhIA.

**Segurança e custo:**
- Tudo em **modo teste**. Nenhuma ativação em produção, preço ou taxa sem
  aprovação explícita do dono.
- Nunca ler nem imprimir valores do `.env`.

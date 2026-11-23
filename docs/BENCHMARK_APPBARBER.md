# Benchmark: AppBarber x NavalhIA

Levantamento de 2026-11-22, feito só com material público: o site
appbarber.com.br, a página de funcionalidades, a Central de Ajuda (178 artigos
no Zendesk) e a página do app na App Store. Nenhuma conta foi criada e nenhum
app foi descompilado. As telas e os textos do AppBarber servem de referência de
**o quê** eles oferecem, não de **como** desenhar o nosso.

## Quem é o AppBarber

- StarApp Sistemas (Chapecó/SC). Tem um produto irmão para salões, o AppBeleza.
- Três peças: o **WebAdmin** (gestão), o **AppBarber PRO** (app do profissional)
  e o **AppBarber Cliente** (app do cliente: nota 4,9 com 115 mil avaliações na
  App Store, nº 29 em Estilo de vida). O app do cliente lista outras
  barbearias, e há avaliações de donos reclamando disso.
- Preço (anual, com 30% de desconto): R$ 55,90 (1 profissional), R$ 76,90
  (2 a 5), R$ 115,15 (6 a 15) e R$ 153,90 (mais de 15) por mês. Sem desconto:
  de R$ 79,90 a R$ 219,90. Teste grátis de 30 dias, com tudo liberado.
- Módulos pagos à parte: Clube de Assinatura, **Prime** (app white-label com o
  nome e a logo da barbearia), Módulo Fiscal (NFS-e e NF-e), créditos de SMS e
  créditos de WhatsApp.
- Posicionamento: um **ERP de barbearia**. A NavalhIA se posiciona como
  **secretária de IA no WhatsApp** e diz na landing que "não é para quem
  procura ERP".

## O ponto mais importante: o WhatsApp deles é fraco

- O lembrete grátis por WhatsApp é **manual**: um botão abre o WhatsApp Web
  com o texto pronto, e alguém clica em enviar.
- O envio automático por WhatsApp exige **comprar créditos**. Não há conversa,
  agendamento nem remarcação pelo WhatsApp.
- O canal principal deles é o push do app, o e-mail e o SMS.

É exatamente o que a NavalhIA faz melhor: atendimento 24h, agendar, remarcar,
cancelar, confirmar presença e PIX, tudo dentro do WhatsApp. Esse diferencial
tem que guiar o roadmap. **Não vale trocá-lo por paridade de ERP.**

## Matriz de funcionalidades

Legenda: ✅ temos · 🟡 parcial · ❌ não temos.
Prioridade: **P1** fazer já · **P2** próximo ciclo · **P3** só com demanda ·
**—** fora do posicionamento.

### Agenda e atendimento

| Funcionalidade AppBarber | NavalhIA | Prioridade | Observação |
|---|---|---|---|
| Agenda online 24h, link e site do estabelecimento | ✅ | — | Link público e agendamento pelo WhatsApp |
| Jornada por profissional e jornada especial por data | ✅/🟡 | P3 | Conferir se existe jornada só para uma data |
| Bloqueio de horários | ✅ | — | `barbershop_closures` |
| Encaixe | 🟡 | P2 | Há menções no código; falta fluxo explícito no painel |
| Agendamento recorrente | 🟡 | P2 | Cliente fixo semanal ou quinzenal é comum em barbearia |
| Lista de espera | ✅ | — | Nossa regra por relógio (dia, hora e serviço) é mais precisa |
| Ordem de chegada (fila presencial) | ❌ | P3 | Para barbearia sem agendamento; foge do foco |
| Rodízio de profissionais | ❌ | P3 | Atribui o próximo barbeiro livre |
| Auxiliares no serviço | ❌ | — | |
| Tempo de serviço diferente por cliente | ❌ | P3 | Barato de fazer: override de duração por cliente |
| Preço por dia da semana e alteração de preço programada | ❌ | P3 | |
| Combos de serviço | 🟡 | P2 | Conferir; vários serviços por agendamento já existem |
| Cross-selling (itens extras ao agendar) | ❌ | **P1** | Na NavalhIA vira uma oferta da IA no WhatsApp ("quer fazer a barba também?"). Aumenta o ticket |

### Relacionamento

| Funcionalidade AppBarber | NavalhIA | Prioridade | Observação |
|---|---|---|---|
| Lembrete de horário | ✅ | — | 24h e 2h no WhatsApp, automático. Melhor que o deles |
| Mensagens de retorno | ✅ | — | Reativação aprovada pelo operador |
| Aniversariantes | ✅ | — | |
| Envio de notícias e promoções | 🟡 | P2 | Existe `message_campaigns`; falta avaliar o painel e o risco de bloqueio do número |
| Pesquisa de satisfação (1 a 5 estrelas por profissional) | ❌ | **P1** | Mensagem fixa no WhatsApp depois do atendimento, com nota por barbeiro no painel. Barato e alinhado ao produto |
| Programa de fidelidade (pontos) | ✅ | — | `loyalty_rewards`, `reward_redemptions` |
| Clube de clientes (desconto automático) | ❌ | P3 | |
| Clube de assinatura (plano mensal com serviços inclusos) | 🟡 | **P1** | Já temos `barbershop_plans`, `client_plan_subscriptions` e `plan_pix_charges`. Falta conferir: uso do plano na agenda, cobrança recorrente, comissão do plano e relatório de assinantes. É a principal tendência das barbearias no Brasil |
| Tags de cliente | 🟡 | P3 | Conferir |
| Cupons de desconto | ❌ | P3 | |
| Sorteios | ❌ | — | |
| Rede social entre barbearia e cliente | ❌ | — | |

### Financeiro e equipe

| Funcionalidade AppBarber | NavalhIA | Prioridade | Observação |
|---|---|---|---|
| Comissão por serviço | 🟡 | **P1** | Existem `commission_percentage` e `commission_amount`. Falta o fechamento: relatório por período, marcar como pago e regra sem efeito retroativo |
| Vales e adiantamentos, bonificações e descontos | ❌ | **P1** | Completa o fechamento de comissão; dono com equipe pede |
| Gorjeta e caixinha | ❌ | P2 | |
| Comissão de produto | ❌ | P3 | Depende de produtos |
| Remuneração fixa (salário) | ❌ | P3 | |
| Comandas e consumo do cliente | ❌ | P2 | Ver "Decisão sobre comanda" abaixo |
| Caixa, sangria e fluxo de caixa | ❌ | — | Coisa de ERP |
| Contas a pagar e a receber, despesas | ❌ | — | Coisa de ERP |
| Taxas de cartão e desconto por forma de pagamento | ❌ | — | |
| Pagamento online (cartão no app) | 🟡 | P2 | Temos PIX. Sinal ou pagamento antecipado contra falta é um bom tema para a IA |
| Pacotes (sessões compradas x usadas) | 🟡 | P2 | Parecido com o clube; reaproveitar o mesmo modelo |
| Estoque (saldo, validade, consignado, código de barras) | ❌ | — | Coisa de ERP |
| Módulo fiscal (NFS-e e NF-e) | ❌ | P3 | Só se aparecer cliente pedindo; via parceiro (Focus NFe, eNotas, etc.) |

### Relatórios

| Funcionalidade AppBarber | NavalhIA | Prioridade | Observação |
|---|---|---|---|
| Agendamentos por dia, hora e canal | ✅/🟡 | P2 | Conferir quebra por canal (WhatsApp, link, painel) |
| Taxa de ocupação | 🟡 | P2 | |
| Taxa de retorno | 🟡 | P2 | |
| Ticket médio (vários tipos) | 🟡 | P2 | |
| Clientes novos no período | 🟡 | P3 | |
| Relatório de assinaturas | ❌ | P1 | Junto com o clube de assinatura |
| Painel de inteligência em tempo real | ✅ | — | Diferencial nosso |

### Plataforma

| Funcionalidade AppBarber | NavalhIA | Prioridade | Observação |
|---|---|---|---|
| App do profissional (agenda, comissões, bloqueios, encaixe) | 🟡 | **P1** | Hoje é o painel web no celular. Proposta: PWA instalável com push, depois Capacitor se precisar estar nas lojas |
| App do cliente | ❌ | — | O cliente da NavalhIA usa o WhatsApp, e é isso que vendemos. O app deles mostra concorrentes ao cliente, o que donos criticam |
| App white-label (Prime) | ❌ | P3 | Só no plano Premium, se houver demanda |
| Multi-unidades | 🟡 | P2 | Prometido no plano Premium; conferir o que existe |
| Perfis de acesso (recepção, gestor, profissional) | ✅/🟡 | P3 | Ver `docs/RBAC_MATRIZ.md` |
| Importação de dados de outro sistema | ❌ | **P1** | Remove a barreira para quem vem do AppBarber, Trinks ou Booksy: importar clientes, serviços e histórico por CSV |
| Pixel do Facebook | ❌ | P3 | |
| Anamnese e prontuário | ❌ | — | Coisa de salão e estética |

## Decisão sobre comanda

No AppBarber todo agendamento gera uma comanda, e a comissão só é efetivada
quando ela é finalizada. Para a NavalhIA, a sugestão é **não** criar comanda
nem caixa. O agendamento concluído passa a ser o fato que gera comissão,
pontos, pesquisa de satisfação e baixa no plano. Isso entrega o fechamento da
equipe sem virar ERP.

## Ordem sugerida (P1)

1. **Fechamento de comissão com vales**: relatório por período, vales e
   adiantamentos, marcar como pago. Atende o dono com equipe, que é o cliente
   do plano Profissional e do Premium.
2. **Clube de assinatura completo**: uso na agenda e pela IA ("você tem 1 corte
   do plano este mês"), cobrança recorrente por PIX ou cartão, relatório.
3. **Pesquisa de satisfação no WhatsApp**: nota de 1 a 5 depois do atendimento
   e média por barbeiro no painel.
4. **Cross-sell pela IA**: oferta de itens extras configurados por serviço.
5. **Importação por CSV**: ferramenta de migração para quem vem da concorrência.
6. **PWA do barbeiro com push**: agenda do dia, bloqueios, encaixe e comissão.

## Próximos passos de pesquisa (opcionais)

- **Teste grátis de 30 dias no WebAdmin**, para ver fluxos e telas de comissão,
  clube e relatórios. Exige que o dono da NavalhIA crie a conta e leia os
  termos de uso (https://appbarber.com.br/termodeuso) antes.
- **Gravações de tela** do AppBarber Cliente e do PRO feitas num iPhone.
- **Repetir o levantamento** com Trinks, Booksy e Avec, para ver se as P1
  aparecem em todos.

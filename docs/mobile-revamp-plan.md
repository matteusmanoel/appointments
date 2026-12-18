# Mobile UX Revamp, Onboarding Typeform + IA e OTP WhatsApp — Plano e Decisões

Branch: `feat/mobile-ux-onboarding-otp`
Escopo: 7 frentes de produto/UX focadas em mobile, onboarding guiado e recuperação de acesso por WhatsApp.

Este documento registra o plano, as decisões de arquitetura/UX, as novas variáveis de ambiente,
a nova migration SQL e as configurações recomendadas de Branding no Stripe.

---

## Regras de marca respeitadas

- pt-BR, tom direto e orientado a dor/benefício/oferta.
- Termos proibidos **nunca** usados na UI/textos/código novo: `secretária`, `secretária virtual`, `no-show`.
  Usamos `atendente`, `assistente` e `falta`. (O valor de banco `no_show` permanece como enum interno;
  o rótulo visível é sempre "Faltou".)
- Planos: Essencial R$147, Profissional R$297, Premium R$449.
- Contatos públicos: `contato@navalhia.com`, WhatsApp de suporte `5545988432998`.
- Segurança: nenhum token/segredo em código ou testes. Tudo via variáveis de ambiente,
  documentadas em `.env.example`.

---

## Frente 1 — Vídeo de carregamento no primeiro acesso

**Artefatos**
- Script gerador: `scripts/media/make-loading-intro.sh` (usa `ffmpeg`, reexecutável).
- Saídas em `public/`: `loading-intro.mp4` (~95 KB), `loading-intro.webm` (~72 KB),
  `loading-intro-poster.jpg` (~34 KB). Formato vertical 1080×1920, ~4 s, dark + glow violeta + fio dourado + tagline.

**UX / arquitetura**
- Componente `src/components/LoadingIntro.tsx` montado no topo da árvore (`App.tsx`), acima do router.
- Exibido **uma vez por navegador** via `localStorage` (`navalhia_intro_seen`) — ver `src/lib/first-access-splash.ts`.
- `autoPlay muted playsInline`, `<source>` WebM + MP4, `poster` para primeiro quadro instantâneo.
- Botão **"Pular"** (respeita `safe-area-inset-top`) e **dismiss automático** ao terminar o vídeo.
- **Fallbacks graciosos**: `prefers-reduced-motion` → não roda; autoplay bloqueado ou `onError` →
  splash CSS (gradiente radial violeta + logo + fio dourado) por ~1,6 s; timeout de segurança para nunca travar.
- Lógica pura testada em `src/lib/first-access-splash.test.ts`.

---

## Frente 2 — Onboarding Typeform + "Falar com uma IA" (substitui o tour guiado)

**Remoção do tour antigo**
- `driver.js` removido do fluxo: `src/lib/setup-tour.ts` deixa de ser usado pelo `MainLayout`
  e a dependência sai do `package.json`. Gatilhos (`markSetupTourTrigger`) passam a abrir o novo onboarding.

**Fluxo Typeform (`src/components/onboarding/*`, rota `/app/onboarding-inicial` + overlay `OnboardingGate` após a 1ª troca de senha)**
- Uma pergunta por tela, barra de progresso fina no topo, seta de voltar sutil, transições suaves,
  otimizado para toque. Etapas:
  1. WhatsApp da barbearia (confirma/atualiza; normaliza DDI 55).
  2. Barbeiros (adição rápida de múltiplos).
  3. Serviços (templates prontos de `src/lib/service-templates.ts` + cadastro rápido).
  4. Horário de funcionamento.
  5. Conexão do WhatsApp — exibida para **Profissional/Premium**; **Essencial conclui direto**.
- Estado de conclusão persistido por barbearia (`localStorage`, `navalhia_onboarding_done:<id>`),
  para não repetir o onboarding.

**"Falar com uma IA"**
- Disponível na tela inicial do fluxo e no topo de cada etapa. Abre `AiSetupChat` (chat guiado no app,
  resumo animado do que já foi coletado, respostas rápidas).
- Backend dedicado em `backend/src/routes/onboarding.ts` (JWT + admin/manager):
  - `POST /api/onboarding/ai-chat` — `{ message, draft?, stage? }` → `{ reply, draft, stage, quickReplies?, mode }`.
    Sem estado no servidor (o cliente guarda o rascunho). Rate limit: 40 msgs / 10 min por barbearia
    (`ONBOARDING_AI_RATE_MAX`).
  - `POST /api/onboarding/ai-chat/apply` — grava WhatsApp, horários, barbeiros e serviços numa transação
    (pula nomes já existentes) e devolve `next: "connect_whatsapp"`.
- Núcleo puro em `backend/src/lib/onboarding-assistant.ts`: parsers pt-BR (telefone c/ DDI 55, lista de
  barbeiros, serviços/preços, horários "seg a sáb 9h às 19h") e guia determinístico.
- **Fallback sem `OPENAI_API_KEY`**: o guia determinístico conduz tudo. Com a chave, `gpt-4o-mini` responde em
  JSON validado por zod; qualquer erro/saída inválida cai no guia. Revisão e confirmação final são sempre
  determinísticas (o modelo nunca conclui sozinho). Testes sem rede e sem banco.

**Conexão do WhatsApp (setup simples)**
- Reaproveita `whatsappApi.start(phone)` (Uazapi) para gerar o **código de pareamento**.
- Botão único: copia o código para a área de transferência (feedback visual) e abre o WhatsApp
  (`whatsapp://` com fallback `https://wa.me`/web), com orientação visual
  **Configurações > Dispositivos conectados > Conectar dispositivo**.

---

## Frente 3 — OTP via WhatsApp (Uazapi) para recuperação de acesso

**Backend**
- Módulo `backend/src/lib/password-otp.ts`: geração de código de 6 dígitos, `hash` seguro (sha-256 + pepper),
  expiração curta (10 min), rate limit e limite de tentativas.
- Envio por WhatsApp via instância OTP dedicada (`UAZAPI_OTP_INSTANCE_TOKEN` + `UAZAPI_BASE_URL`) usando
  o client Uazapi existente (`sendText`). **Token lido só de env — nunca hardcode.**
- Rotas novas em `backend/src/routes/auth.ts`:
  - `POST /api/auth/otp/request` — body `{ email, channel: "whatsapp" | "email" }`. WhatsApp é o principal;
    e-mail é o secundário (reaproveita o envio SES existente). Resposta neutra (não revela se a conta existe).
  - `POST /api/auth/otp/verify` — body `{ email, code, new_password }`. Valida hash/expiração/tentativas e troca a senha.
- Migration idempotente: tabela `password_reset_otps` (índices + expiração) — ver abaixo.

**Frontend**
- Tela de recuperação no `Login.tsx`: **WhatsApp é o método principal**, com **"receber por e-mail"** como
  alternativa selecionável (ou quando o WhatsApp falhar). Passo de código (6 dígitos, `input-otp`) + nova senha.
- `authApi.requestOtp` / `authApi.verifyOtp` em `src/lib/api.ts`.

**Decisões de segurança (revisão automática)**
- *Canal WhatsApp = número operacional da conta:* o OTP é sempre entregue ao WhatsApp **cadastrado**
  da barbearia (nunca ao solicitante). Mesmo que outro papel peça a recuperação, o código chega ao
  dono. A edição do telefone da barbearia é restrita a admin. Modelo de operador solo → aceito por
  design; o e-mail segue como fallback.
- *Anti-enumeração:* `/otp/request` responde sempre 200 com o mesmo shape; para e-mails desconhecidos
  devolvemos uma máscara plausível no mesmo formato (indistinguível do caso real).
- *Força bruta:* 5 tentativas por código + rate limit (6/min por IP, 4/15min por conta) + TTL de 10 min
  limitam as tentativas a ~5 por código num espaço de 1e6 — risco desprezível sem lockout adicional.

**Variáveis de ambiente (documentadas em `.env.example`)**
- `UAZAPI_OTP_INSTANCE_TOKEN` — token da instância Uazapi usada para enviar OTP (nunca commitado).
- `UAZAPI_OTP_INSTANCE_NAME` — nome da instância (ex.: `KSsgcX`), para diagnóstico/log.
- `UAZAPI_BASE_URL` — já existente; servidor Uazapi (ex.: `https://severo.orkesio.dev`).

---

## Frente 4 — Repaginação do layout e ocultação de telas em desenvolvimento

**Feature flag** `src/lib/feature-flags.ts`: `showInDevelopmentFeatures` (`VITE_SHOW_DEV_FEATURES === "true"`,
default **oculto**). Centraliza o que está "em desenvolvimento".

**Ocultado da navegação (default)**
- Item "Atendimento" (`/app/whatsapp-interno`) e "Planos" (`/app/planos`) saem da sidebar.
- Na página **Integrações**, as tabs em desenvolvimento somem: **Cérebro** (`brain`),
  **Testar e publicar** (`preview`) e **Chaves de API** (`api-keys`).

**Rotas preservadas com segurança**
- As rotas continuam existindo; deep links antigos para tabs/rotas ocultas **redirecionam** para o destino
  pronto equivalente (ex.: `?step=brain` → `?step=connect`), sem quebrar nada.
- A gestão de assinatura continua acessível pelo badge de plano na sidebar e pelo alerta de cobrança.

**Arquitetura de informação (decisão)**
- As abas prontas que sobram são **Conectar**, **Horários** e **Notificações**. Mantivemos esse trio
  consolidado no hub de **Integrações/Conexão** (menor risco de quebrar deep links e queries já existentes
  do que espalhar as tabs entre Configurações e Relatórios). A sugestão do Manoel (Conectar+Horários em
  Configurações; Notificações em Relatórios) foi avaliada; optou-se pela consolidação por ser a IA mais
  limpa para operador solo em mobile e por isolar o "em desenvolvimento" atrás de uma única flag.

---

## Frente 5 — Bottombar no mobile

- `src/components/layout/MobileBottomNav.tsx`: barra fixa inferior, visível só em `< md`.
- 5 itens essenciais (Dashboard, Agendamentos, Clientes, Relatórios, Menu). Ícones limpos, estado ativo destacado.
- `safe-area-inset-bottom` para iPhone/PWA. "Menu" abre a sidebar completa (sheet) — a sidebar permanece
  acessível pelo hambúrguer no header.
- Conteúdo das páginas ganha `padding-bottom` no mobile (no `MainLayout`) para a barra nunca cobrir botões/cards.

---

## Frente 6 — Assinatura/Checkout

- Card de assinatura em Configurações (admin) em `src/components/billing/SubscriptionCard.tsx`: plano atual
  com preço, badge de status (Ativa / Pagamento pendente / Bloqueada via `billing_alert`), benefícios e ações
  (Gerenciar assinatura, Fazer upgrade; upgrade oculto no Premium).
- **Stripe Embedded Checkout**: o SDK instalado (`@stripe/stripe-js` 8.7.0 / `@stripe/react-stripe-js` 5.6.0)
  **não aceita `appearance`** em `StripeEmbeddedCheckoutOptions` (só `clientSecret`, `fetchClientSecret`,
  `onComplete` e callbacks). Tema só via Dashboard Branding (abaixo) ou `branding_settings` na Checkout Session
  (não existe nos tipos do `stripe-node` 17.7.0 do backend; exigiria upgrade do SDK/API version). No app
  estilizamos só a moldura (resumo do plano + anel violeta); constantes em `src/lib/stripe-appearance.ts`.

### Stripe Customer Portal hospedado (`billing.stripe.com`) — Branding manual

O portal hospedado **não aceita CSS do app**. O Manoel deve configurar em
**Stripe Dashboard → Settings → Branding**:

- **Cor da marca (brand / accent):** `#6D28D9` (violeta NavalhIA).
- **Cor de destaque/secundária:** `#8B5CF6`.
- **Logo:** `public/navalhia-logo-header.png` (fundo transparente).
- **Ícone:** `public/favicon.ico` ou `public/logo-v5.png` recortado quadrado.
- **Cor de fundo (se disponível):** tom escuro `#0A0A0F`; texto claro.
- Aplicar o mesmo Branding no modo **Test** e **Live**.

---

## Frente 7 — Menos subtítulos, mais orientação dinâmica

- `src/components/guide/GuideCard.tsx` (+ `GuideCardRow`): card curto com ícone em badge pulsante, brilho
  "sheen" em loop, entrada fade/slide e dispensa persistida (`navalhia_guide_dismissed:<id>`). Tudo desligado
  com `prefers-reduced-motion`. Keyframes novos em `tailwind.config.ts`.
- Telas principais revisadas no mobile: parágrafos longos e subtítulos explicativos reduzidos.
- Micro-copy objetiva + tooltips `(i)` (componente `InfoHint` existente).
- **Cards interativos** com micro-animações (CSS/SVG) guiando o usuário — ver `src/components/onboarding`
  e cards de ação nas telas revisadas.

---

## Verificação

- Frontend: `npm test` + `npm run build`.
- Backend: `cd backend && npm run build` (tsc) + `npm test`.
- Nota de ambiente: a sandbox de desenvolvimento **não tem servidor Postgres** (apenas o client `psql`).
  Testes backend que exigem banco degradam graciosamente (padrão `dbAvailable` já usado no repo) e são
  executados de verdade no CI/orquestrador com Postgres. Os testes novos seguem o mesmo padrão.

## Novas variáveis de ambiente (resumo)

| Variável | Uso | Obrigatória |
|---|---|---|
| `UAZAPI_OTP_INSTANCE_TOKEN` | Token da instância Uazapi para enviar OTP | Sim (para OTP via WhatsApp) |
| `UAZAPI_OTP_INSTANCE_NAME` | Nome da instância OTP (diagnóstico/log) | Não |
| `UAZAPI_BASE_URL` | Servidor Uazapi (já existente) | Sim |
| `VITE_SHOW_DEV_FEATURES` | Mostra telas/tabs em desenvolvimento (default: oculto) | Não |

> **Nota:** a sandbox bloqueia escrita em `.env.example` (guarda de arquivos `.env*`).
> Adicionar manualmente ao `.env.example` antes do deploy:
> ```
> UAZAPI_OTP_INSTANCE_TOKEN=
> UAZAPI_OTP_INSTANCE_NAME=
> VITE_SHOW_DEV_FEATURES=
> ```
> (`UAZAPI_BASE_URL` já existe no `.env.example`.)

## Nova migration

`supabase/migrations/20261218120000_password_reset_otps.sql` — idempotente
(`CREATE TABLE IF NOT EXISTS`, índices `IF NOT EXISTS`). Aplicar **antes do deploy** que ativar o OTP.

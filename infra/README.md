# Infraestrutura — Terraform (staging e production)

O mesmo código em `infra/production` descreve **staging** e **production**. Não há um segundo root module. O que separa os ambientes:

- `environment` no tfvars: `staging` ou `production` (validation recusa outro valor).
- State S3 distinto: `backend-staging.hcl` (`staging/terraform.tfstate`) e `backend-production.hcl` (`production/terraform.tfstate`).

`environment` tem que ser o mesmo ambiente do `-backend-config`. O Terraform não cruza os dois sozinho: tfvars de staging com a key de production renomeia ou destrói o que está em produção.

Desenvolvimento continua só na máquina local.

CloudFormation em `infra/api/` e `infra/static/` é legado da conta antiga (`321225686266`). Não use nesses scripts. Na conta nova as Lambdas de staging seguem o padrão `*-staging` (como `navalhia-api-staging`); produção gera `*-production`, não `*-prod`.

## Arquitetura aprovada

- Frontend: **Vercel** (`https://navalhia.com`, `www` redireciona para o apex). `enable_static_cdn` default `false`: não cria bucket S3 de site estático nem CloudFront. `true` cria os dois (OAC `navalhia-static-<environment>`).
- API: Lambda + HTTP API (`us-east-2`), nome `navalhia-<environment>`. Sem domínio próprio, a URL pública dos webhooks é o `api_endpoint` do API Gateway já no primeiro apply (`aws_apigatewayv2_api.http` não depende da Lambda; a integration é que une as duas — não há ciclo). `api_public_url` é só um override opcional.
- Workers: Lambda + EventBridge (1 min / 5 min / 5 min) + fila SQS do worker de IA. Nomes levam `-<environment>` (`production` ou `staging`).
- Buckets de artifacts e knowledge: `navalhia-<papel>-<env_short>-<account>`. `env_short` é `prod` em production e `staging` em staging. O bucket estático só existe com `enable_static_cdn=true`, no mesmo padrão.
- Banco: **Supabase Pro** (recriar o projeto; MCP ainda não aponta para NavalhIA) — na prática o alvo atual é Neon (pooler em `DATABASE_URL`, direto em `DATABASE_URL_DIRECT`).
- WhatsApp: o example de produção usa **`whatsapp_provider=evolution`** (host externo; nada é provisionado aqui). Uazapi continua disponível no código.
- E-mail: SES `us-east-2`. Com `attach_custom_domains=false` **não** se cria identidade de domínio. `ses_sender_email` (example: `contato@navalhia.com`) cria uma identidade de e-mail com verificação individual. A identidade é o endereço: os dois states não podem criar o mesmo e-mail (o segundo apply falha com AlreadyExists). A conta está em **sandbox**: só destinatários também verificados recebem.
- DNS: domínio `navalhia.com` na **Cloudflare** fica para um passo posterior (`attach_custom_domains=true`). Com o flag true, `app_subdomain` / `api_subdomain` têm que diferir entre os ambientes — o domínio customizado é único na conta. Route 53 registrar é bloqueado no Free Plan.
- Budget: `navalhia-monthly-<environment>`. E-mail em `budget_email` (no example, placeholder `budget-alerts@example.com` — o endereço real fica só no tfvars local). Limite USD 30.
- `NODE_ENV` da Lambda permanece `production` também em staging: outro valor libera caminhos que o backend trata como não-produção.
- Front de produção: `VITE_NATIVE_AI_UI=false` (esconde Inteligência editável, Atendimento, cérebro, créditos e disparo em massa).

Conta AWS autorizada: `214976551341`. Perfil: `personal`. Região de compute: `us-east-2`.

Não coloque Access Key no Terraform. Autentique com `AWS_PROFILE=personal`.

## Nomes por ambiente

Sufixo da conta nos buckets: `214976551341`. `enable_static_cdn=false` (padrão): sem bucket `static`, sem OAC e sem distribuição CloudFront.

| Recurso | production | staging |
|---|---|---|
| State key | `production/terraform.tfstate` | `staging/terraform.tfstate` |
| S3 artifacts | `navalhia-artifacts-prod-214976551341` | `navalhia-artifacts-staging-214976551341` |
| S3 knowledge | `navalhia-knowledge-prod-214976551341` | `navalhia-knowledge-staging-214976551341` |
| S3 static (só com CDN) | `navalhia-static-prod-214976551341` | `navalhia-static-staging-214976551341` |
| OAC (só com CDN) | `navalhia-static-production` | `navalhia-static-staging` |
| Lambda API | `navalhia-api-production` | `navalhia-api-staging` |
| Lambda worker AI | `navalhia-worker-ai-production` | `navalhia-worker-ai-staging` |
| Lambda scheduled | `navalhia-worker-scheduled-production` | `navalhia-worker-scheduled-staging` |
| Lambda knowledge | `navalhia-worker-knowledge-production` | `navalhia-worker-knowledge-staging` |
| Log groups | `/aws/lambda/<nome da função>` | `/aws/lambda/<nome da função>` |
| IAM roles | o mesmo nome da função | o mesmo nome da função |
| HTTP API | `navalhia-production` | `navalhia-staging` |
| SQS / DLQ | `navalhia-ai-jobs-production`, `navalhia-ai-jobs-dlq-production` | `navalhia-ai-jobs-staging`, `navalhia-ai-jobs-dlq-staging` |
| EventBridge | `navalhia-worker-*-production` | `navalhia-worker-*-staging` |
| SNS | `navalhia-alarms-production` | `navalhia-alarms-staging` |
| Alarmes | `navalhia-api-production-errors`, `navalhia-api-production-duration` | `navalhia-api-staging-errors`, `navalhia-api-staging-duration` |
| Budget | `navalhia-monthly-production` | `navalhia-monthly-staging` |

Inline policies (`navalhia-api-policy`, `navalhia-worker-ai-policy`, `navalhia-worker-ai-sqs-policy`, etc.) são nomes dentro da role. A role já leva o ambiente, então não colidem entre states. O stage `$default` do HTTP API também é por API.

Logs: cada função tem log group `/aws/lambda/<function_name>`, `logging_config` apontando para ele, e a role com `logs:CreateLogStream` e `logs:PutLogEvents` em `<arn-do-grupo>:*` (o ARN do grupo sem `:*` não cobre o log stream, e a Lambda não grava).

Output `resource_names` repete esta tabela a partir das mesmas expressões.

## Comandos

```bash
export AWS_PROFILE=personal
make infra-fmt
make infra-validate
make infra-plan
make infra-security
# make infra-deploy   # pede confirmação humana APPLY; não use -auto-approve
```

`make infra-plan` e `make infra-deploy` usam `backend-production.hcl`. Staging não passa pelo Makefile: init com `backend-staging.hcl` e tfvars próprios (`environment = "staging"`).

`make infra-deploy` **não** foi executado nesta entrega. Não rode `terraform apply` daqui sem ok explícito.

## 1. Bootstrap (cria o bucket de state)

Ainda **não** rode isto sem autorização de apply.

```bash
export AWS_PROFILE=personal
aws sts get-caller-identity --profile personal
# Account deve ser 214976551341

cd infra/bootstrap
cp terraform.tfvars.example terraform.tfvars
terraform init
terraform plan
# terraform apply    # somente após aprovação explícita
```

O bucket `navalhia-tfstate-214976551341` tem versionamento, AES256, bloqueio público, lifecycle (MPU 7d, versões 90d) e `prevent_destroy`. Lock nativo S3 (`use_lockfile`), sem DynamoDB. Os dois ambientes compartilham o bucket; a key é que separa o state.

## 2. Backend (staging e production)

`infra/production/backend.tf` não tem `key`. Sem `-backend-config`, o `terraform init` pede a key e para. Até o bucket existir, `terraform init -backend=false` (é o que `make infra-validate` faz).

```bash
export AWS_PROFILE=personal
cd infra/production

# production — pareie com environment = "production"
terraform init -reconfigure -backend-config=backend-production.hcl

# staging — pareie com environment = "staging"
terraform init -reconfigure -backend-config=backend-staging.hcl
```

`-reconfigure` é obrigatório ao trocar de ambiente no mesmo diretório. O `.terraform/` guarda o backend da última init; sem `-reconfigure` o plan seguinte pode ir para o state errado.

| Arquivo | key |
|---|---|
| `backend-production.hcl` | `production/terraform.tfstate` |
| `backend-staging.hcl` | `staging/terraform.tfstate` |

## 3. Plano

```bash
export AWS_PROFILE=personal
cd infra/production
cp terraform.tfvars.example terraform.tfvars
# preencha DATABASE_URL, JWT_SECRET, APP_ENCRYPTION_KEY, UAZAPI_*, OPENAI_API_KEY
# staging: outro arquivo, com environment = "staging" (e segredos/URLs de staging)
terraform init -reconfigure -backend-config=backend-production.hcl
terraform plan -var-file=terraform.tfvars
```

Sem o bucket de state: `terraform init -backend=false` e plan local. Não aplique esse plano em cima de um state remoto depois sem `init -migrate-state` consciente.

## 4. Migrar o state — inclusive se staging estiver em `production/`

O backend antigo gravava tudo em `production/terraform.tfstate`. Se esse objeto descreve **staging** (Lambdas `*-staging`, ou o único apply feito foi o de staging), não faça init com `backend-production.hcl` e `environment=production`: o Terraform trata esses recursos como produção e renomeia ou destrói.

Antes do primeiro init do ambiente certo:

1. Copie o objeto. Não apague a origem até o destino estar íntegro.

```bash
aws s3 cp \
  s3://navalhia-tfstate-214976551341/production/terraform.tfstate \
  s3://navalhia-tfstate-214976551341/staging/terraform.tfstate \
  --profile personal --region us-east-2
```

2. `terraform init -reconfigure -backend-config=backend-staging.hcl`
3. `terraform plan` com tfvars de staging. O plano tem que ser pequeno (drift), não uma recriação da conta.
4. Só então decida a key `production/`: state vazio para um apply novo de produção, ou backup. A origem fica até essa conferência.

Se `production/terraform.tfstate` já for produção de fato, não copie para staging. Staging começa com state vazio.

State local (init com `-backend=false` que chegou a aplicar):

```bash
cd infra/production
terraform init -reconfigure -backend-config=backend-production.hcl -migrate-state
```

Confirme o copy local → S3 na key do ambiente certo. Não delete o state local até o remote estar íntegro. `-migrate-state` manda para a key do `-backend-config` desta init — confira qual hcl está na linha de comando.

## 5. Recuperação de state

1. Listar versões da key do ambiente:
   - production: `aws s3api list-object-versions --bucket navalhia-tfstate-214976551341 --prefix production/terraform.tfstate --profile personal --region us-east-2`
   - staging: troque o prefix por `staging/terraform.tfstate`
2. Restaurar uma versão anterior do objeto.
3. Lockfile órfão (só se nenhum apply estiver em curso):
   - `aws s3 rm s3://navalhia-tfstate-214976551341/production/terraform.tfstate.tflock --profile personal --region us-east-2`
   - staging: `staging/terraform.tfstate.tflock`

## 6. Teardown (não rode agora)

Ordem segura, **por ambiente** (o `-backend-config` tem que ser o daquele state):

1. `attach_custom_domains=false` e aplicar (solta aliases).
2. Esvaziar buckets de artifacts/knowledge e, se `enable_static_cdn`, o static (knowledge tem dados — confirme backup).
3. `terraform destroy` em `infra/production` (state e knowledge têm `prevent_destroy`; static também, quando o CDN existe). Remover o lifecycle só de propósito.
4. Só então destroy do bootstrap — e só quando os dois states tiverem saído do bucket.

## Sem domínio próprio (padrão atual)

`attach_custom_domains` default e no `terraform.tfvars.example` é `false`. Neste modo o Terraform **não cria**:

- certificados ACM (`aws_acm_certificate.cdn` em us-east-1 e `api` em us-east-2);
- identidade SES de domínio (`aws_sesv2_email_identity.domain`) nem tokens DKIM;
- domínio/mapping customizado no API Gateway (já eram `count`-ados).

`enable_static_cdn=false` também não cria o certificado do CloudFront (`local.acm_cdn_count` exige os dois flags).

O que usar no lugar:

- `app_public_url` = `https://navalhia.com` em produção (vira `APP_URL`).
- Webhooks (`UAZAPI_WEBHOOK_PUBLIC_URL` / `EVOLUTION_WEBHOOK_PUBLIC_URL`) usam `aws_apigatewayv2_api.http.api_endpoint` no 1º apply. `api_public_url` só como override. Sem isso, com a URL dedicada vazia, `evolutionWebhookUrl()` cai em `APP_URL` (a origem Vercel).
- `cors_origin` não pode ser vazio (validation). Example de produção: `https://navalhia.com,https://www.navalhia.com`. Com `enable_static_cdn=true`, depois do 1º apply acrescente `,https://<output cloudfront_domain>`.
- `ses_sender_email`: **sem default e obrigatória** com `attach_custom_domains=false` (o plan recusa vazio). Example: `contato@navalhia.com`. Cria `aws_sesv2_email_identity.sender`; `FROM_EMAIL` é esse endereço. Verifique o link no inbox. Staging que for usar o mesmo endereço não deve criar a identidade de novo.
- Output `custom_domain_resource_counts` e os `local.*_count` devem ser 0 para ACM / SES de domínio / API domain quando `attach_custom_domains` é false, e `static_cdn` 0 quando `enable_static_cdn` é false. Confira com `terraform console -var-file=terraform.tfvars.example`.

## Domínio Cloudflare (`navalhia.com`) — passo posterior

Comprar o domínio **na Cloudflare**, não na AWS. Só ligue o flag depois dos CNAMEs de validação existirem e os certificados estarem ISSUED. Staging precisa de hostnames próprios antes de `attach_custom_domains=true`.

1. Apply inicial com `attach_custom_domains=false` (já é o padrão; não cria ACM nem identidade SES de domínio).
2. `attach_custom_domains=true` e novo plan/apply — aí saem os outputs `cloudflare_acm_validation_cdn` (só se `enable_static_cdn=true`) e `cloudflare_acm_validation_api` → CNAMEs na Cloudflare.
3. Output `ses_dkim_tokens` → CNAMEs `{token}._domainkey.navalhia.com` → `{token}.dkim.amazonses.com`.
4. Quando ACM = ISSUED, um apply com o flag true anexa aliases e o domínio da API.
5. Tráfego, se o CDN estiver ligado:
   - `app` CNAME → `cloudfront_domain`
   - apex (`navalhia.com`) CNAME flattening → o mesmo CloudFront
   - `api` CNAME → `api_custom_domain_target`

## Frontend

O front é a **Vercel**. Configure `VITE_API_URL` **depois** do apply (output `api_gateway_url`) e faça um novo deploy na Vercel. `CHECKOUT_REQUIRE_RISK_ACCEPTANCE` permanece ligado: o front com o aceite de risco precisa ir ao ar nessa janela.

O bloco abaixo só vale com `enable_static_cdn=true` (aí o output `static_bucket` deixa de ser null):

```bash
# VITE_API_URL = output api_gateway_url (depois do apply). Não use api.navalhia.com enquanto attach_custom_domains for false.
VITE_API_URL="$API_GATEWAY_URL" VITE_NATIVE_AI_UI=false npm ci && npm run build
aws s3 sync dist s3://$(terraform -chdir=infra/production output -raw static_bucket) --delete --profile personal --region us-east-2
aws cloudfront create-invalidation --distribution-id $(terraform -chdir=infra/production output -raw cloudfront_distribution_id) --paths "/*" --profile personal
```

## Backend zip

```bash
cd backend && npm ci && npm run build
zip -r ../dist-api.zip dist package.json package-lock.json node_modules -x "*.map"
# lambda_zip_path = caminho do zip no terraform.tfvars
```

Placeholder em `infra/production/placeholder/` só existe para `validate`/`plan` sem o zip real.

## Supabase Pro

O MCP conectado hoje **não** é um projeto NavalhIA. Depois de criar o projeto Pro:

1. Habilitar extensão `vector`.
2. Aplicar `supabase/migrations/*.sql` em ordem (CLI ou MCP `apply_migration`).
3. Colocar a connection string **pooler + SSL** em `DATABASE_URL` (SSM/tfvars local, não no git).
4. `DATABASE_SSL=true` já vai na Lambda.

Não rode `confirm_cost` / `create_project` daqui sem um novo ok explícito — o Pro é pago.

## Secrets

Não entram no git. `terraform.tfvars` está no `.gitignore`. O state S3 é criptografado; mesmo assim evite `terraform show` em canais públicos. Rotação: atualizar tfvars local + apply, ou `aws lambda update-function-configuration`.

## Rollback

- Código da API de produção: `aws lambda update-function-code` com o zip anterior em `s3://navalhia-artifacts-prod-214976551341`. Staging: `s3://navalhia-artifacts-staging-214976551341`.
- Front na Vercel: rollback do deployment. CDN estático, se existir: sync do `dist` anterior + invalidation.
- Infra: `terraform apply` de um plan gerado a partir de um commit anterior, no `-backend-config` do ambiente certo.

## `prevent_destroy`

Usado só em: bucket de **state**, **static** (SPA, somente quando `enable_static_cdn=true`) e **knowledge** (documentos de clientes). Lambdas, API e logs podem ser recriados.

Se um state antigo ainda tem CloudFront/bucket static e o flag está false, o `moved` aponta esses endereços para `[0]` e o plan pede destroy. O bucket static recusa o destroy por `prevent_destroy`. Para tirá-lo deste módulo sem apagar o bucket: `terraform state rm` nos endereços do CDN. Para apagar de verdade: remova o lifecycle de propósito e aplique.

variable "environment" {
  type        = string
  description = "Ambiente deste state: staging ou production. O mesmo módulo gera os dois; a key do remote state vem de backend-staging.hcl ou backend-production.hcl. Lambdas, API, roles e log groups usam este valor por extenso (navalhia-api-staging / navalhia-api-production)."

  validation {
    condition     = contains(["staging", "production"], var.environment)
    error_message = "environment deve ser \"staging\" ou \"production\"."
  }
}

variable "aws_region" {
  type        = string
  description = "Região de compute. Nesta conta Free Plan deve ser us-east-2."
  default     = "us-east-2"

  validation {
    condition     = var.aws_region == "us-east-2"
    error_message = "A conta Free Plan só permite Lambda/API/S3 de app em us-east-2."
  }
}

variable "domain_name" {
  type        = string
  description = "Apex do domínio na Cloudflare (sem www)."
  default     = "navalhia.com"
}

variable "app_subdomain" {
  type        = string
  description = "Hostname do SPA."
  default     = "app"
}

variable "api_subdomain" {
  type        = string
  description = "Hostname da API."
  default     = "api"
}

variable "attach_custom_domains" {
  type        = bool
  description = "true somente depois dos CNAMEs de validação ACM existirem na Cloudflare e os certificados estarem ISSUED. false (padrão): não cria ACM (cdn/api), identidade SES de domínio, nem domínio customizado no API Gateway. O FQDN (app_subdomain/api_subdomain) tem que ser diferente entre staging e production: o domínio customizado é único na conta."
  default     = false
}

variable "enable_static_cdn" {
  type        = bool
  description = "true cria o bucket S3 do SPA e a distribuição CloudFront. false (padrão): o front está na Vercel e esses recursos não são criados."
  default     = false
}

variable "budget_email" {
  type        = string
  description = "E-mail do AWS Budget e dos alarmes SNS. O example traz um placeholder; o endereço real fica só no terraform.tfvars local."
  default     = "budget-alerts@example.com"
}

variable "budget_limit_usd" {
  type        = string
  description = "Limite mensal de custo AWS (USD)."
  default     = "30"
}

variable "from_email" {
  type        = string
  description = "Remetente SES quando attach_custom_domains=true (endereço @domain_name após DKIM). Sem domínio próprio, FROM_EMAIL usa ses_sender_email se este não for vazio."
  default     = "no-reply@navalhia.com"
}

variable "create_ses_sender_identity" {
  type        = bool
  description = "true cria a identidade SES de e-mail (ses_sender_email). false não cria: a policy ses:SendEmail/SendRawEmail usa a identidade de domínio já existente arn:aws:ses:us-east-2:214976551341:identity/navalhia.com."
  default     = true
}

variable "ses_sender_email" {
  type        = string
  description = "Identidade SES de e-mail (verificação individual, não de domínio). Sem default. Obrigatória quando attach_custom_domains=false — o plan recusa vazio para não deixar o remetente sem verificação. Com o flag true (identidade de domínio), pode ser vazio. Em sandbox, só destinatários também verificados recebem; os demais ficam pendentes."

  validation {
    condition     = var.attach_custom_domains || can(regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$", var.ses_sender_email))
    error_message = "Com attach_custom_domains=false, ses_sender_email é obrigatório (endereço a verificar individualmente no SES). Não deixe o remetente sem identidade."
  }
}

variable "app_public_url" {
  type        = string
  description = "URL pública do front quando attach_custom_domains=false (produção: https://navalhia.com; a URL *.vercel.app continua válida). Vazio com o flag false deixa APP_URL vazio (não cai em app.navalhia.com). Com o flag true, é ignorada."
  default     = ""
}

variable "api_public_url" {
  type        = string
  description = "Override opcional da URL pública da API quando attach_custom_domains=false. Vazio (padrão) usa aws_apigatewayv2_api.http.api_endpoint no mesmo apply (a API HTTP não depende da Lambda; não há ciclo). Com o flag true, é ignorada."
  default     = ""
}

variable "cors_origin" {
  type        = string
  description = "Origens CORS da API, separadas por vírgula. Não pode ser vazio (fail closed). Produção na Vercel: https://navalhia.com,https://www.navalhia.com. Com enable_static_cdn=true, acrescente https://<cloudfront_domain> depois do 1º apply."
  default     = "https://navalhia.com,https://www.navalhia.com"

  validation {
    condition     = length([for o in split(",", var.cors_origin) : o if trimspace(o) != ""]) > 0
    error_message = "cors_origin não pode ser vazio (fail closed). Informe ao menos uma origem, ex.: https://appointments-psi-five.vercel.app."
  }
}

variable "log_retention_days" {
  type        = number
  description = "Retenção finita dos logs (custo)."
  default     = 14
}

variable "database_url" {
  type        = string
  description = "Postgres Supabase (pooler + SSL). Nunca commitar o valor real."
  sensitive   = true
  default     = ""
}

variable "database_url_direct" {
  type        = string
  description = "Postgres SEM pooler (conexão direta, SSL) para os workers: advisory locks de sessão e jobs longos. Declarada sem valor; informe via TF_VAR_database_url_direct. Vazio só é aceito se DATABASE_URL NÃO for um pooler (ou se allow_workers_on_pooler=true). Ver docs/DB_CONEXOES_NEON.md."
  sensitive   = true
  default     = ""

  # Avaliada no `terraform plan`/`apply` (precisa dos valores; `terraform validate` não executa). Nunca imprime os valores.
  validation {
    condition = (
      var.database_url_direct != "" ||
      var.database_url == "" || # segredo vazio é barrado pelo guard de segredos vazios (outro tema)
      var.allow_workers_on_pooler ||
      !can(regex("(?i)(-pooler\\.|:6543/|:6543\\?|pgbouncer=true)", var.database_url))
    )
    error_message = "DATABASE_URL parece apontar para um pooler (-pooler / porta 6543 / pgbouncer) e database_url_direct está vazio: os workers usam pg_advisory_lock de SESSÃO, que vaza ou some atrás de pooler de transação. Informe TF_VAR_database_url_direct (host sem -pooler) ou, sabendo do risco, allow_workers_on_pooler=true. Ver docs/DB_CONEXOES_NEON.md."
  }

  validation {
    condition     = var.database_url_direct == "" || can(regex("^postgres(ql)?://", var.database_url_direct))
    error_message = "database_url_direct deve começar com postgres:// ou postgresql://."
  }

  validation {
    condition     = var.database_url_direct == "" || !can(regex("(?i)(-pooler\\.|:6543/|:6543\\?|pgbouncer=true)", var.database_url_direct))
    error_message = "database_url_direct NÃO pode ser um pooler (-pooler / porta 6543 / pgbouncer=true): precisa ser a conexão direta (ep-xxxx sem -pooler)."
  }
}

variable "allow_workers_on_pooler" {
  type        = bool
  description = "Escape consciente: permite database_url_direct vazio mesmo com DATABASE_URL de pooler (advisory locks de sessão podem vazar; ver docs/DB_CONEXOES_NEON.md). Padrão false."
  default     = false
}

variable "jwt_secret" {
  type        = string
  description = "Segredo JWT. Nunca commitar o valor real."
  sensitive   = true
  default     = ""
}

variable "app_encryption_key" {
  type        = string
  description = "Chave de criptografia dos tokens Uazapi (32+ chars ou 64 hex)."
  sensitive   = true
  default     = ""
}

variable "uazapi_base_url" {
  type        = string
  description = "Base da Uazapi paga (não usar free.uazapi.com em produção)."
  default     = ""
  sensitive   = true
}

variable "uazapi_admin_token" {
  type        = string
  description = "Token admin Uazapi."
  default     = ""
  sensitive   = true
}

variable "openai_api_key" {
  type        = string
  description = "Chave OpenAI do worker de IA. Vazia desliga o modelo, não o worker."
  default     = ""
  sensitive   = true
}

variable "stripe_secret_key" {
  type        = string
  description = "Stripe da conta de testes. Vazio desliga checkout."
  default     = ""
  sensitive   = true
}

variable "stripe_webhook_secret" {
  type      = string
  default   = ""
  sensitive = true
}

variable "stripe_price_id" {
  type    = string
  default = ""
}

variable "stripe_price_id_essential" {
  type    = string
  default = ""
}

variable "stripe_price_id_pro" {
  type    = string
  default = ""
}

variable "stripe_price_id_premium" {
  type    = string
  default = ""
}

variable "stripe_price_id_extra_number" {
  type    = string
  default = ""
}

variable "stripe_price_id_followup_credit" {
  type    = string
  default = ""
}

variable "lambda_zip_path" {
  type        = string
  description = "Zip único (legado) usado por TODAS as funções. Prefira lambda_zip_paths (um zip por função, gerado por `npm run bundle:lambdas`). Vazio + lambda_zip_paths vazio = placeholder (só plan/validate)."
  default     = ""
}

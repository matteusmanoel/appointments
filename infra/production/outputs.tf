output "account_id" {
  value       = data.aws_caller_identity.current.account_id
  description = "Deve ser 214976551341."
}

output "cloudfront_domain" {
  value       = try(aws_cloudfront_distribution.app[0].domain_name, null)
  description = "CNAME Cloudflare de app (e apex com flattening) quando enable_static_cdn=true. null com o front na Vercel."
}

output "cloudfront_distribution_id" {
  value = try(aws_cloudfront_distribution.app[0].id, null)
}

output "api_gateway_url" {
  value       = aws_apigatewayv2_api.http.api_endpoint
  description = "URL da API sem domínio customizado."
}

output "api_custom_domain_target" {
  value       = try(aws_apigatewayv2_domain_name.api[0].domain_name_configuration[0].target_domain_name, null)
  description = "CNAME de api.navalhia.com na Cloudflare (após attach_custom_domains)."
}

output "static_bucket" {
  value       = try(aws_s3_bucket.static[0].bucket, null)
  description = "Bucket do SPA. null quando enable_static_cdn=false."
}

output "artifacts_bucket" {
  value = aws_s3_bucket.artifacts.bucket
}

output "knowledge_bucket" {
  value = aws_s3_bucket.knowledge.bucket
}

output "lambda_api_name" {
  value = aws_lambda_function.api.function_name
}

output "health_url" {
  value = "${aws_apigatewayv2_api.http.api_endpoint}/health"
}

output "cloudflare_acm_validation_cdn" {
  description = "Registros DNS na Cloudflare para emitir o certificado do CloudFront (us-east-1). null/vazio quando attach_custom_domains=false."
  value = flatten([
    for cert in aws_acm_certificate.cdn : [
      for dvo in cert.domain_validation_options : {
        name  = dvo.resource_record_name
        type  = dvo.resource_record_type
        value = dvo.resource_record_value
      }
    ]
  ])
}

output "cloudflare_acm_validation_api" {
  description = "Registros DNS na Cloudflare para emitir o certificado da API (us-east-2). null/vazio quando attach_custom_domains=false."
  value = flatten([
    for cert in aws_acm_certificate.api : [
      for dvo in cert.domain_validation_options : {
        name  = dvo.resource_record_name
        type  = dvo.resource_record_type
        value = dvo.resource_record_value
      }
    ]
  ])
}

output "ses_dkim_tokens" {
  description = "CNAMEs DKIM do SES (us-east-2) para colar na Cloudflare. null quando attach_custom_domains=false."
  value       = try(aws_sesv2_email_identity.domain[0].dkim_signing_attributes[0].tokens, null)
}

output "ses_sender_identity" {
  description = "Identidade SES de e-mail criada quando create_ses_sender_identity=true e attach_custom_domains=false. null quando o SendEmail usa a identidade de domínio já existente."
  value       = try(aws_sesv2_email_identity.sender[0].email_identity, null)
}

output "app_url" {
  description = "APP_URL efetivo (domínio customizado ou app_public_url)."
  value       = local.app_url
}

output "webhook_public_urls" {
  description = "URLs públicas dos webhooks. Sem domínio próprio, derivadas de api_endpoint (ou de api_public_url se houver override) já no 1º apply."
  value = {
    uazapi    = local.uazapi_webhook_public_url
    evolution = local.evolution_webhook_public_url
  }
}

output "custom_domain_resource_counts" {
  description = "Contagens esperadas com o flag atual (0 quando attach_custom_domains=false)."
  value = {
    attach_custom_domains      = var.attach_custom_domains
    enable_static_cdn          = var.enable_static_cdn
    static_cdn                 = local.static_cdn_count
    acm_cdn                    = local.acm_cdn_count
    acm_api                    = local.acm_api_count
    ses_domain_identity        = local.ses_domain_identity_count
    ses_sender_identity        = local.ses_sender_identity_count
    create_ses_sender_identity = var.create_ses_sender_identity
    apigw_custom_domain        = local.apigw_custom_domain_count
  }
}

output "budget_name" {
  value = aws_budgets_budget.monthly.name
}

output "sns_alarms_topic" {
  value       = aws_sns_topic.alarms.arn
  description = "Confirme a inscrição no e-mail de budget_email."
}

output "resource_names" {
  description = "Nomes físicos deste environment. staging e production não podem repetir estes valores na mesma conta."
  value = {
    environment = local.environment
    env_short   = local.env_short
    s3 = {
      artifacts = aws_s3_bucket.artifacts.bucket
      knowledge = aws_s3_bucket.knowledge.bucket
      static    = try(aws_s3_bucket.static[0].bucket, null)
    }
    lambdas = {
      api              = aws_lambda_function.api.function_name
      worker_ai        = aws_lambda_function.worker_ai.function_name
      worker_scheduled = aws_lambda_function.worker_scheduled.function_name
      worker_knowledge = aws_lambda_function.worker_knowledge.function_name
    }
    log_groups = {
      api              = aws_cloudwatch_log_group.api.name
      worker_ai        = aws_cloudwatch_log_group.worker_ai.name
      worker_scheduled = aws_cloudwatch_log_group.worker_scheduled.name
      worker_knowledge = aws_cloudwatch_log_group.worker_knowledge.name
    }
    iam_roles = {
      api              = aws_iam_role.api.name
      worker_ai        = aws_iam_role.worker_ai.name
      worker_scheduled = aws_iam_role.worker_scheduled.name
      worker_knowledge = aws_iam_role.worker_knowledge.name
    }
    api_gateway = aws_apigatewayv2_api.http.name
    sqs = {
      ai_jobs     = aws_sqs_queue.ai_jobs.name
      ai_jobs_dlq = aws_sqs_queue.ai_jobs_dlq.name
    }
    event_rules = {
      worker_ai        = aws_cloudwatch_event_rule.worker_ai.name
      worker_scheduled = aws_cloudwatch_event_rule.worker_scheduled.name
      worker_knowledge = aws_cloudwatch_event_rule.worker_knowledge.name
    }
    sns_alarms = aws_sns_topic.alarms.name
    alarms = {
      api_errors   = aws_cloudwatch_metric_alarm.api_errors.alarm_name
      api_duration = aws_cloudwatch_metric_alarm.api_duration.alarm_name
    }
    budget         = aws_budgets_budget.monthly.name
    cloudfront_oac = try(aws_cloudfront_origin_access_control.static[0].name, null)
  }
}

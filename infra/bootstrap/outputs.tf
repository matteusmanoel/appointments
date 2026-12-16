output "state_bucket_name" {
  description = "Bucket S3 para o backend dos stacks staging e production."
  value       = aws_s3_bucket.state.bucket
}

output "state_bucket_arn" {
  description = "ARN do bucket de state."
  value       = aws_s3_bucket.state.arn
}

output "backend_snippet" {
  description = "Bloco backend parcial para infra/production/backend.tf. A key fica em backend-production.hcl ou backend-staging.hcl."
  value       = <<-EOT
    terraform {
      backend "s3" {
        bucket       = "${aws_s3_bucket.state.bucket}"
        region       = "${var.aws_region}"
        encrypt      = true
        use_lockfile = true
      }
    }
  EOT
}

# Backend remoto parcial — a key NÃO fica aqui.
# O mesmo backend.tf serve staging e production; a key entra no init:
#   terraform init -reconfigure -backend-config=backend-production.hcl
#   terraform init -reconfigure -backend-config=backend-staging.hcl
#
# Até o bucket existir: terraform init -backend=false
#
# Autenticação: AWS_PROFILE=personal (não coloque Access Key aqui).
# environment no tfvars tem que ser o mesmo ambiente do -backend-config.

terraform {
  backend "s3" {
    bucket       = "navalhia-tfstate-214976551341"
    region       = "us-east-2"
    encrypt      = true
    use_lockfile = true
  }
}

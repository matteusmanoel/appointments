# State de production. A key ainda não existe no bucket; não é migração de outro prefixo.
# Pareie com environment = "production" no tfvars.
# terraform init -reconfigure -backend-config=backend-production.hcl
key = "production/terraform.tfstate"

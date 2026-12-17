# State de staging já aplicado. Pareie com environment = "staging" no tfvars.
# Não migrar: production/ e staging/ não existem no bucket.
# terraform init -reconfigure -backend-config=backend-staging.hcl
key = "env/staging/app/terraform.tfstate"

---
# Generado por @autonoma/agents (pnpm agents:render). No editar: cambiar packages/config o agents/.
name: autonoma-staging-smoke-smoke-daily
description: Corrida programada diaria del agente de humo (criterio de la Etapa 2).
agent: ../agents/smoke.md
environment_id: ../environments/cloud-default.yaml
vault_ids:
  - ../vaults/ops-smoke.yaml
budget:
  type: limit
  max_list_cost:
    amount: "50"
    currency: USD
schedule:
  type: cron
  expression: 25 8 * * *
  timezone: America/Argentina/Buenos_Aires
metadata:
  autonoma_agent: smoke
  autonoma_trigger: deployment
---

Corrida programada del agente de humo. Usá como run_ref la fecha de hoy en formato AAAA-MM-DD, seguida de "-deployment-" y de un sufijo de 6 letras minúsculas al azar que inventes ahora (así cada corrida tiene su propia referencia).

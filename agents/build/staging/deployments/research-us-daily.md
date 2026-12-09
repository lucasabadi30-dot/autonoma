---
# Generado por @autonoma/agents (pnpm agents:render). No editar: cambiar packages/config o agents/.
name: autonoma-staging-market-researcher-research-us-daily
description: Investigación (lun, mié y vie) del mercado de EE.UU. (prueba de mercado de productos digitales).
agent: ../agents/market-researcher.md
environment_id: ../environments/cloud-web.yaml
vault_ids:
  - ../vaults/ops-market-researcher.yaml
budget:
  type: limit
  max_list_cost:
    amount: "200"
    currency: USD
schedule:
  type: cron
  expression: 20 3 * * 1,3,5
  timezone: America/Argentina/Buenos_Aires
metadata:
  autonoma_agent: market-researcher
  autonoma_trigger: deployment
  autonoma_market: US
---

Corrida programada de investigación. Mercado: US. Tipo de corrida: trend_scan. Buscá productos digitales (e-books, planners, plantillas, planillas) que estén vendiendo en EE.UU. y que podrían adaptarse a Argentina.

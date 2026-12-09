---
# Generado por @autonoma/agents (pnpm agents:render). No editar: cambiar packages/config o agents/.
name: autonoma-staging-market-researcher-research-ar-daily
description: Investigación (lun, mié y vie) del mercado argentino (demanda y competencia local para los nichos de EE.UU.).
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
  expression: 20 5 * * 1,3,5
  timezone: America/Argentina/Buenos_Aires
metadata:
  autonoma_agent: market-researcher
  autonoma_trigger: deployment
  autonoma_market: AR
---

Corrida programada de investigación. Mercado: AR. Tipo de corrida: niche_deep_dive. Partí de los hallazgos de la corrida de EE.UU. más reciente y buscá demanda, precios y competencia en Argentina para esos nichos.

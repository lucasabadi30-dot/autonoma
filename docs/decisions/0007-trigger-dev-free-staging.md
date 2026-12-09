# ADR-0007 — Trigger.dev en plan Free: un proyecto por entorno

- **Estado**: aceptado — 2026-12-09
- **Contexto**: primer deploy del worker a staging (run `deploy-staging` 48207257947). Corrige ADR-0003 M3 ("staging en Hobby").

## Hallazgo

- `trigger deploy --env staging` falló con `Environment not found` en el proyecto `proj_uzvzoyrkfsvzexkdiqra` (plan Free).
- Doc oficial (`trigger.dev/docs/deployment/overview`, actualizada 2026-11-30): *"If you are using the Trigger.dev Cloud, staging deploys are only available on the Hobby and Pro plans."* La página de precios lista para Free: "Dev and Prod environments" y "Preview branches".
- Sin `--env`, `deploy` va a `prod` con un token personal; recomiendan pasar siempre `--env`.

## Decisión

1. **Un proyecto de Trigger.dev por entorno de AUTÓNOMA.** El proyecto actual queda dedicado a staging y su entorno `prod` *es* staging (variables con `APP_ENV=staging`, `AUTONOMA_ENV=staging`, base de staging). Nunca se apunta a datos ni cuentas de producción.
2. El workflow `deploy-staging` despliega con `--env ${TRIGGER_DEPLOY_ENV:-prod}` (variable del environment `staging` de GitHub). Si el proyecto pasa a Hobby/Pro, se puede poner `TRIGGER_DEPLOY_ENV=staging` sin tocar código.
3. Producción usará **otro proyecto** de Trigger.dev (plan Pro cuando haya ingresos, ADR-0003 M3), con su propio `TRIGGER_PROJECT_REF` en el environment `production` de GitHub.
4. Límite de Free relevante: 10 schedules. Hoy se usan 2 (`worker-heartbeat`, `agent-runs-reconcile`); los crons de agentes viven en deployments de Managed Agents, no en Trigger.dev.

## Consecuencias

- `TRIGGER_SECRET_KEY` de la ops-api de staging es la clave del entorno *Production* de este proyecto.
- El nombre del proyecto en el dashboard ("claude code") es cosmético; conviene renombrarlo a `autonoma-staging`.

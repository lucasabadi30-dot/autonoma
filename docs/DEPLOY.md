# Despliegue — staging y producción

Todo lo de esta guía lo configura el Dueño en cada plataforma (OWNER_TODO #4–#10). Los valores secretos se cargan en la plataforma, nunca en el repo ni en el chat. Tabla de variables: `docs/integrations/ENV.md`.

> **Desde 2026-12-09 (ADR-0008)** staging se aprovisiona solo: el workflow `deploy-staging` usa los secretos del environment `staging` de GitHub y los scripts de `infra/scripts/` para crear y desplegar Sentry, Railway, Trigger.dev y Vercel. Los pasos manuales de abajo quedan como referencia y para producción.

## Supabase (base de datos)

1. Proyectos `autonoma-staging` y `autonoma-prod`.
2. En GitHub → Settings → Environments, crear `staging` (y luego `production`, con aprobación requerida) y cargar el secreto `DATABASE_URL` con la cadena **Shared pooler, session mode** (Supabase → botón **Connect** → host `aws-…pooler.supabase.com`, puerto **5432**, usuario `postgres.<project-ref>`).
   - Por qué (doc oficial de Supabase, verificada 2026-12-09): la conexión directa `db.<ref>.supabase.co` es **sólo IPv6** en Free y Pro (salvo el add-on IPv4) y los runners de GitHub Actions salen por IPv4 (Railway usa la misma cadena para no depender de su salida IPv6). El pooler compartido es IPv4 en todos los planes; el modo **sesión** soporta prepared statements y locks consultivos (los usa el migrador). El modo transacción (puerto 6543) **no** se usa.
3. El workflow `deploy-staging` aplica `pnpm --filter @autonoma/db db:migrate` y `db:seed` en cada push a `main`. Las migraciones son reversibles (`db:rollback`), pero en staging/prod no se baja a cero.

## Vercel (storefront y dashboard)

Dos proyectos importados desde el repo, plan **Pro** (ADR-0003 M8):

| Proyecto | Root Directory | Framework | Health |
|---|---|---|---|
| `autonoma-storefront` | `apps/storefront` | Next.js | `/api/health` |
| `autonoma-dashboard` | `apps/dashboard` | Next.js | `/api/health` |

- Install command: `corepack enable && pnpm install --frozen-lockfile` (Vercel detecta pnpm por `packageManager`).
- Build command: `cd ../.. && pnpm turbo run build --filter=@autonoma/<app>...`
- Variables: `APP_ENV=staging`, `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN`. El resto llega con las etapas 6–11.
- Vercel despliega solo con su integración de Git: `main` → entorno de staging/preview.

## Railway (ops-api)

- Servicio desde el repo, **Dockerfile path** `infra/docker/ops-api.Dockerfile`, build context = raíz.
- Healthcheck path: `/health` (responde 503 si la DB no contesta).
- Variables: `APP_ENV=staging`, `DATABASE_URL` (pooler compartido, **modo sesión**, puerto 5432), `SENTRY_DSN`, `LOG_LEVEL=info`. `PORT` la inyecta Railway.
- Etapa 2 (agentes): `OPS_API_TOKEN_SALT` (valor aleatorio de ≥ 48 caracteres, generado con un gestor de contraseñas; no se reutiliza en producción), `ANTHROPIC_WEBHOOK_SIGNING_KEY` (el `whsec_…` del paso de webhooks), `TRIGGER_SECRET_KEY` (clave con nombre de acceso **Trigger only** del entorno *Production* del proyecto de staging en Trigger.dev — ADR-0007).
- Generar un dominio público (Settings → Networking → Generate Domain): esa URL `https://…` es la `OPS_API_URL`.

## Trigger.dev (worker)

1. Un proyecto de Trigger.dev **por entorno de AUTÓNOMA** (ADR-0007): el proyecto de staging está en plan Free, que sólo tiene los entornos Dev y Prod, así que staging se despliega a su entorno `prod`. Producción usará otro proyecto (plan Pro cuando haya ventas — ADR-0003 M3).
2. En GitHub, environment `staging`: secreto `TRIGGER_ACCESS_TOKEN` (token personal o de proyecto para deploy) y variable `TRIGGER_PROJECT_REF`. Opcional: variable `TRIGGER_DEPLOY_ENV` (por defecto `prod`; `staging` sólo si el proyecto pasa a Hobby/Pro).
3. En el dashboard de Trigger.dev, variables del entorno **Production** del proyecto de staging: `APP_ENV=staging`, `SENTRY_DSN`, `WORKER_HEARTBEAT_URL` (opcional). Etapa 2: `DATABASE_URL` (pooler, modo sesión), `AUTONOMA_ENV=staging`, `ANTHROPIC_API_KEY` (del workspace `staging`), `OPS_API_URL`, `AGENT_RUNTIME=managed`.
4. El workflow `deploy-staging` corre `trigger deploy --env $TRIGGER_DEPLOY_ENV` (por defecto `prod`). La tarea `worker-heartbeat` corre cada 10 min: su éxito es el `/health` del worker.

## Anthropic (agentes, Etapa 2 — ADR-0006)

1. API key del workspace `staging` → Trigger.dev (`ANTHROPIC_API_KEY`). Para el primer `ant apply` / `agents:provision` / corrida `smoke`, Claude la usa desde su sesión mediante el formulario seguro de credenciales (nunca por chat).
2. Webhook: Console → Manage → Webhooks → endpoint `https://<OPS_API_URL>/internal/anthropic/webhook`, eventos de sesión (`session.status_idled`, `session.status_terminated`, `session.budget_reached`, `session.requires_action`) y `deployment_run.failed`. El secreto `whsec_…` se muestra una vez: va a Railway como `ANTHROPIC_WEBHOOK_SIGNING_KEY`.
3. Orden: deploy de ops-api → `agents:render` → `ant apply` → `agents:provision` → `agents:run --agent smoke`.

## Sentry

Cuatro proyectos (storefront, dashboard, ops-api, worker); el DSN de cada uno va a su plataforma. Recolección de datos mínima por código (`@autonoma/shared/sentry`).

## Smoke de staging (criterio de la Etapa 1)

```bash
curl -fsS https://<storefront-staging>/api/health
curl -fsS https://<dashboard-staging>/api/health
curl -fsS https://<ops-api-staging>/health
# worker: última corrida de worker-heartbeat en el dashboard de Trigger.dev = Completed
```

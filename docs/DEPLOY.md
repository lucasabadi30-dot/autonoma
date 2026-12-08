# Despliegue — staging y producción

Todo lo de esta guía lo configura el Dueño en cada plataforma (OWNER_TODO #4–#10). Los valores secretos se cargan en la plataforma, nunca en el repo ni en el chat. Tabla de variables: `docs/integrations/ENV.md`.

## Supabase (base de datos)

1. Proyectos `autonoma-staging` y `autonoma-prod`.
2. En GitHub → Settings → Environments, crear `staging` (y luego `production`, con aprobación requerida) y cargar el secreto `DATABASE_URL` con la **conexión directa** (no el pooler) del proyecto.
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
- Variables: `APP_ENV=staging`, `DATABASE_URL` (pooler de Supabase), `SENTRY_DSN`, `LOG_LEVEL=info`. `PORT` la inyecta Railway.

## Trigger.dev (worker)

1. Proyecto en Trigger.dev (plan Hobby para staging, Pro para prod — ADR-0003 M3).
2. En GitHub, environment `staging`: secreto `TRIGGER_ACCESS_TOKEN` (token personal o de proyecto para deploy) y variable `TRIGGER_PROJECT_REF`.
3. En el dashboard de Trigger.dev, variables del entorno staging: `APP_ENV=staging`, `SENTRY_DSN`, `WORKER_HEARTBEAT_URL` (opcional).
4. El workflow `deploy-staging` corre `trigger deploy --env staging`. La tarea `worker-heartbeat` corre cada 10 min: su éxito es el `/health` del worker.

## Sentry

Cuatro proyectos (storefront, dashboard, ops-api, worker); el DSN de cada uno va a su plataforma. Recolección de datos mínima por código (`@autonoma/shared/sentry`).

## Smoke de staging (criterio de la Etapa 1)

```bash
curl -fsS https://<storefront-staging>/api/health
curl -fsS https://<dashboard-staging>/api/health
curl -fsS https://<ops-api-staging>/health
# worker: última corrida de worker-heartbeat en el dashboard de Trigger.dev = Completed
```

# ADR-0008 — Staging aprovisionado desde GitHub Actions con tokens del Dueño

- **Estado**: aceptado — 2026-12-09
- **Contexto**: el Dueño pidió no tener que configurar paneles a mano. Cargó en el environment `staging` de GitHub: `DATABASE_URL`, `TRIGGER_ACCESS_TOKEN`, `TRIGGER_SECRET_KEY`, `RAILWAY_API_TOKEN` (token de cuenta), `VERCEL_TOKEN`, `ANTHROPIC_API_KEY` (workspace `staging`), `SENTRY_AUTH_TOKEN`; variables `TRIGGER_PROJECT_REF`, `SENTRY_ORG`. Corrige ADR-0003 M8 para staging.

## Fuentes verificadas (2026-12-09)

- Railway: `docs.railway.com/guides/cli`, `/cli/{init,link,up,variable}`, `/builds/dockerfiles`, `/reference/pricing/free-trial`; CLI `@railway/cli` 5.79.0 (`--help` leído). Token de cuenta en `RAILWAY_API_TOKEN`; `railway variable set KEY --stdin --skip-deploys`; Dockerfile fuera de la raíz con la variable de servicio `RAILWAY_DOCKERFILE_PATH`; plan Free: USD 5/mes de uso, sin tarjeta, 1 proyecto, los servicios **se duermen** sin tráfico.
- Vercel: `vercel.com/docs/cli/{project,link,env,deploy}`, REST `POST /v11/projects`, `PATCH /v9/projects/{id}`; CLI `vercel` 68.9.0 (`--help` leído). `env add --environment <t> --force` con valor por stdin.
- Sentry: `docs.sentry.io/api/` — `GET /organizations/{org}/projects/`, `GET /organizations/{org}/teams/`, `POST /teams/{org}/{team}/projects/` (`project:write`), `GET /projects/{org}/{project}/keys/` (`dsn.public`).
- Trigger.dev: `trigger.dev/docs/config/extensions/syncEnvVars` — sincroniza antes del deploy al entorno destino; `isSecret` con la forma de arreglo; `override` true por defecto.

## Decisión

1. `deploy-staging` (tras CI en `main`, o manual) hace todo, idempotente: migraciones → proyectos y DSN de Sentry (`infra/scripts/sentry-projects.mjs`) → ops-api en Railway (`infra/scripts/railway-ops-api.mjs`: proyecto `autonoma-staging`, servicio `ops-api`, variables por stdin, dominio `*.up.railway.app`, `railway up`, espera `/health`) → worker en Trigger.dev con `syncEnvVars` (sólo con `TRIGGER_SYNC_ENV=1`) → storefront y dashboard en Vercel (`infra/scripts/vercel-apps.mjs`).
2. `OPS_API_TOKEN_SALT` lo genera el script la primera vez (48 bytes aleatorios) y se conserva en Railway; nunca se imprime (se enmascara en Actions) y se sincroniza al worker para el runtime `sdk`.
3. Planes de staging sin costo: Railway Free y Vercel Hobby (uso no comercial: staging no vende). Producción sigue en Railway Hobby/Pro y Vercel Pro (ADR-0003 M8). Que ops-api se duerma en staging es aceptable: el primer request la despierta.
4. Cada proveedor tiene un solo entorno de AUTÓNOMA por proyecto (como ADR-0007): el entorno "production" de Railway y Vercel del proyecto de staging **es** staging.

## Consecuencias

- Ningún secreto pasa por el chat ni por la sesión de Claude: viven en GitHub y en cada plataforma.
- Rotar un token = reemplazar el secreto en GitHub y relanzar `deploy-staging`.
- El Dueño no configura paneles; sólo renueva tokens al vencer (el primero: `TRIGGER_ACCESS_TOKEN`, 2027-03-09).

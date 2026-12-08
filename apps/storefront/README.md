# @autonoma/storefront

Tienda multimarca de AUTÓNOMA (Etapa 6).

- `GET /api/health` → `{status, service, commit, env}` (no-store).
- Sentry se activa sólo con `SENTRY_DSN` / `NEXT_PUBLIC_SENTRY_DSN`.
- Despliegue: Vercel Pro (ADR-0003 M8), Root Directory `apps/storefront`.

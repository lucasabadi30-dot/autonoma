# infra

- `docker/ops-api.Dockerfile`: imagen de la Ops API para Railway (build desde la raíz del repo).
- `supabase/`: configuración, buckets y políticas (las migraciones viven en `packages/db/migrations`).
- `scripts/`: bootstrap, verificación de entorno y `vault-credentials.ts` (Etapa 2, ADR-0002 D9).

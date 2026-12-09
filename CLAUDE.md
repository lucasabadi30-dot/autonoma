# CLAUDE.md — AUTÓNOMA

Sistema que opera una empresa digital casi autónoma de productos digitales (e-books + complementos) para Argentina. Especificación completa: `docs/PROMPT_MAESTRO.md`.

## Arranque de cada sesión (obligatorio)

1. Leer este archivo, `docs/PROMPT_MAESTRO.md` y `docs/STATUS.md`.
2. Revisar `docs/OWNER_TODO.md` y `docs/decisions/` (los ADR ganan sobre el PROMPT_MAESTRO donde lo corrigen).

## Reglas clave

- Trabajar por etapas (PROMPT_MAESTRO §23); no avanzar sin criterios cumplidos y evidencia en `docs/STATUS.md`; cerrar con tag `stage-N-done`.
- Antes de codear contra una API externa, su ficha en `docs/integrations/` debe estar ✅ verificada. Si la doc oficial contradice el PROMPT_MAESTRO, gana la doc: ADR en `docs/decisions/`.
- El dinero nunca depende de un LLM. Agentes → Ops API (MCP) → Gobernador → API externa → lectura de verificación.
- Secretos jamás en repo, logs, prompts ni memoria de agentes.
- Idioma: docs en español; código, identificadores y commits en inglés; textos a clientes en español rioplatense.

## Convenciones

- Monorepo pnpm + Turborepo, Node 22, TypeScript `strict`. Drizzle, zod, Vitest, Playwright, pino, Sentry.
- Dinero: `bigint` centavos + `currency`. Fechas `timestamptz` UTC, mostrar en `America/Argentina/Buenos_Aires`. IDs uuid v7.
- Tablas `snake_case` plural; código `camelCase`; archivos `kebab-case`.
- Modelos de IA sólo desde `packages/config/models.yaml` (Opus 5.5 con `effort` explícito; sin `temperature/top_p/top_k`; sin `tool_choice` forzado — ver ADR-0002).

## Comandos

```bash
corepack enable && pnpm install          # Node 22, pnpm 10 (packageManager)
pnpm build | pnpm lint | pnpm typecheck  # turbo en todo el monorepo
pnpm format:check                        # prettier (docs/ excluido)
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres pnpm test
DATABASE_URL=... pnpm --filter @autonoma/db db:migrate   # up | db:rollback (down 1) | db:seed
```

- Tests de DB: Postgres con pgvector (local: `apt install postgresql-16-pgvector`; CI: `pgvector/pgvector:pg17`). Sin `TEST_DATABASE_URL` se saltean, salvo en CI (fallan).
- Cambiar esquema: editar `packages/db/src/schema`, generar DDL con drizzle-kit a un dir temporal, crear migración `NNNN_*.up.sql` + `.down.sql` (ver `packages/db/README.md`). Nunca editar una migración aplicada.
- Config: `packages/config/*.yaml`, validados con zod al cargar (`loadConfig`).
- Turbo filtra variables de entorno: si un task necesita una nueva, declararla en `turbo.json`.
- Sentry: `dataCollection` mínimo compartido (`@autonoma/shared/sentry`); sólo se activa con DSN.
- Escaneo de secretos: gitleaks v8.30.1 en CI sobre todo el historial; falsos positivos revisados en `.gitleaksignore`.
- Agentes (ADR-0006): fuentes en `packages/config/agents.yaml` (+ `ops_tools`/`submit_tool`) y `agents/` (prompts); el proyecto `ant apply` se **genera** con `pnpm --filter @autonoma/agents agents:render -- --env <env> --ops-url <url>`; nunca editar `agents/build/` a mano. Agente nuevo = entrada en `agents.yaml` + `agents/definitions/<a>.md` + su `*_submit_result` en ops-api (`UPDATE_SCHEMAS=1` regenera `agents/schemas/`).
- Tokens de agentes: `agents:provision` (al vault, nunca impresos). Nunca loguear ni devolver un token.

## Estado

Etapa 0 cerrada con excepciones; Etapa 1 cerrada (staging andando, aprovisionado por `deploy-staging`, ADR-0008); Etapa 2 con la parte local completa, falta la corrida real en staging — ver `docs/STATUS.md`.

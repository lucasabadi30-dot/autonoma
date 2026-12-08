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

_Se completan en la Etapa 1 (`pnpm install`, `pnpm test`, `pnpm lint`, `pnpm typecheck`, migraciones)._

## Estado

Etapa 0 en curso — ver `docs/STATUS.md`.

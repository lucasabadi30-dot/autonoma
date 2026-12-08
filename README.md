# AUTÓNOMA

Sistema que opera una empresa digital casi autónoma de productos digitales (e-books + complementos) para Argentina. La especificación es `docs/PROMPT_MAESTRO.md`; el estado por etapa, `docs/STATUS.md`; lo que necesita el Dueño, `docs/OWNER_TODO.md`.

## Mapa

| Ruta                      | Qué es                                                                   |
| ------------------------- | ------------------------------------------------------------------------ |
| `apps/storefront`         | Tienda multimarca (Next.js, Vercel)                                      |
| `apps/dashboard`          | Panel del Dueño (Next.js, Vercel)                                        |
| `apps/ops-api`            | Ops API / servidor MCP de operaciones (Hono, Railway)                    |
| `apps/worker`             | Jobs y pipelines (Trigger.dev v4)                                        |
| `packages/db`             | Esquema Drizzle, migraciones reversibles, seeds                          |
| `packages/config`         | Defaults, registro de modelos, agentes y rúbrica (YAML validado con zod) |
| `packages/shared`         | Dinero en centavos `bigint`, fechas, ids uuid v7, logger pino            |
| `packages/governor`       | Gobernador de gasto y riesgo (puro)                                      |
| `packages/integrations/*` | Adaptadores de servicios externos (sólo con ficha ✅)                    |
| `packages/templates/*`    | Plantillas de e-book, planillas, landing y anuncios                      |
| `agents/`                 | Agentes de producción (Claude Managed Agents)                            |
| `infra/`                  | Docker, Supabase, scripts                                                |
| `docs/`                   | Especificación, ADRs, fichas de integración, runbooks, legales           |

## Desarrollo

Requisitos: Node 22 (`.nvmrc`), pnpm vía corepack (`corepack enable`), Postgres con pgvector para los tests de DB.

```bash
pnpm install
pnpm build
pnpm lint
pnpm typecheck
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres pnpm test
```

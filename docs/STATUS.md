# STATUS — estado por etapa con evidencias

| Etapa | Estado | Tag |
|---|---|---|
| 0 — Preparación y verificación de supuestos | ✅ Cerrada con excepciones documentadas (ADR-0004) | `stage-0-done` |
| 1 — Infraestructura inicial | 🟡 Parte local completa y en CI; falta despliegue a staging (cuentas del Dueño #4–#10) | — |
| 2–14 | ⏸️ No iniciadas | — |

## Etapa 0 — 2026-12-08

### Evidencia

- `docs/PROMPT_MAESTRO.md` guardado sin modificar:
  ```
  $ sha256sum docs/PROMPT_MAESTRO.md <upload original>
  f6a12cf6078ae15c2912bfcf1c8740b3a249d2c3529f022d9c180794b6f1fcd8  docs/PROMPT_MAESTRO.md
  f6a12cf6078ae15c2912bfcf1c8740b3a249d2c3529f022d9c180794b6f1fcd8  <upload original>
  ```
- Repositorio remoto `lucasabadi30-dot/autonoma`, push verificado (`git ls-remote` → `refs/heads/main`).
- Red: environment `autonoma` con los hosts de documentación (los sitios de docs se leen con `curl` y con Chromium headless cuando son SPA).
- Verificación de integraciones (detalle y fuente en cada ficha de `docs/integrations/`):

| Estado | Fichas |
|---|---|
| ✅ Verificadas | anthropic, remotion, resend, supabase, trigger-dev, vercel, railway-fly, openai-images, fx-bcra (con llamada real a la API: USD = ARS 1.621 el 04/12/2026) |
| 🟡 Parciales (lo que bloquea su etapa está verificado o anotado) | mercadopago, meta, arca, elevenlabs, higgsfield, research, observability |
| ❌ Pendientes (se usan desde la Etapa 6–8) | google-gemini-veo, fal, legal-ar |

- Decisiones: ADR-0001 (arquitectura), ADR-0002 (11 discrepancias Anthropic), ADR-0003 (11 discrepancias externas, incluida **Mercado Pago Orders API** en lugar de Preferences y la corrección de Meta: **v26.0** es la última versión), ADR-0004 (cierre con excepciones).
- Dato del Dueño: **monotributista** → Factura C por `wsfev1`.
- `docs/OWNER_TODO.md` con 27 tareas ordenadas por bloqueo (#1 y #2 resueltas).

### Criterios

- [~] Cada integración con versión/endpoint/permisos/límites/fecha — 9 completas, 7 parciales, 3 pendientes. Las pendientes y parciales se completan **antes** de implementar su adaptador (regla 0.2.2; ver ADR-0004).
- [x] Lista de tareas del Dueño ordenada por bloqueo.
- [x] ADR-0001 y discrepancias registradas.

## Etapa 1 — 2026-12-08

### Hecho (verificado)

- **Monorepo** pnpm 10.28 + Turborepo 2.11, Node 22, TS strict (`noUncheckedIndexedAccess`, `verbatimModuleSyntax`), ESLint + Prettier. Árbol de §5 en esqueleto: 4 apps, `shared`, `db`, `config`, `governor`, 9 integraciones, 5 plantillas, `agents/`, `infra/`, `.claude/`, `docs/runbooks`, `docs/legal`.
- **`packages/db`**: las 45 tablas de §6 (+ `payments.provider_order_id`, ADR-0003 M5) en Drizzle; 4 migraciones SQL versionadas con `down` escrito a mano (extensiones `pgcrypto`/`citext`/`vector`; tablas; trigger `updated_at` + **RLS en todas las tablas**; 4 vistas materializadas con su contrato de columnas, revocadas a `anon`/`authenticated`). Runner propio con transacción por migración, lock consultivo y checksum.
- **Seeds** idempotentes: `settings` (una fila por sección de `defaults.yaml`), `kill_switch` (desactivado), `tax_rules` (4 placeholders `needs_accountant_review`), `budget_policies` global día/mes en **0** (sin gasto).
- **`packages/config`**: `defaults.yaml` (Apéndice B), `models.yaml` (effort explícito, sin sampling), `media-models.yaml` (alias no verificados marcados), `agents.yaml` (13 agentes, crons fuera del minuto :00), `scoring.yaml` (pesos suman 100). Validación zod estricta al cargar.
- **Apps con health**: ops-api (Hono 5, `/health` con chequeo de DB y 503 si falla), storefront y dashboard (Next.js 16.5, `/api/health`, no-store), worker (Trigger.dev v4.9.4, tarea programada `worker-heartbeat` cada 10 min con ping opcional a monitor de uptime). Imagen Docker de ops-api para Railway (`infra/docker/ops-api.Dockerfile`; el paso `pnpm deploy` se probó localmente y la salida arranca y responde `/health`; el build de la imagen no se pudo probar: sin daemon de Docker en la sesión).
- **Sentry** en las 4 apps, activo sólo con DSN, con `dataCollection` mínimo compartido (sin bodies, headers, cookies, usuario, inputs/outputs de IA ni MCP).
- **CI** (`.github/workflows/ci.yml`, en push y PR): format, lint, build, typecheck, test con Postgres+pgvector como service container, migraciones en DB efímera (up → seed → rollback total → up) y **gitleaks v8.30.1 sobre todo el historial**. `deploy-staging.yml` listo: se activa solo cuando el Dueño cargue los secretos (guía en `docs/DEPLOY.md`).
- `docs/integrations/ENV.md`: dónde vive cada variable; `.env.example` ampliado.

### Evidencia

- Local: `pnpm turbo run build lint typecheck test` → 88/88 tareas OK. Tests: shared 11, config 7, db 8 (contra Postgres 16.15 + pgvector real), ops-api 4, worker 2, storefront 2, dashboard 2 = **36 tests**.
- Smoke local: `ops-api /health` → `{"status":"ok",...,"checks":{"db":"ok"}}` con DB y `"skipped"` sin DB; `storefront /api/health` y `dashboard /api/health` → 200 con `{"status":"ok","service":...}` tras `next build && next start`.
- GitHub Actions, corrida `48169583801` (commit de CI sobre `main`): **checks ✅ 1m29s, secrets-scan ✅**. En el log: `db:test Tests 8 passed (8)` sobre `pgvector/pgvector:pg17`; `migrations applied [0001..0004]` → `seed done` → `migrations reverted [0004..0001]` → `migrations applied [0001..0004]`.
- gitleaks: 2 hallazgos en el historial, revisados como falsos positivos (nombres de variables vacías en §24.1 del PROMPT_MAESTRO) y registrados por fingerprint en `.gitleaksignore`; luego `no leaks found`.
- Problemas encontrados y resueltos: `default(0n)` rompe drizzle-kit (se usa `sql\`0\``); turbo en modo estricto no pasaba `TEST_DATABASE_URL` y los tests de DB se salteaban en silencio (se declaró en `turbo.json` y CI falla si falta); `setup-node@v5` activa caché de pnpm antes de que exista pnpm (desactivado); Sentry v11 reemplazó `sendDefaultPii` por `dataCollection`.

### Criterios

- [x] `pnpm test` verde (local y CI).
- [x] Migraciones aplican en DB limpia y son reversibles (test up → down total → up, y CLI en CI).
- [ ] Los 4 servicios responden `/health` **en staging** — bloqueado por OWNER_TODO #5–#9 (Supabase, Vercel, Railway, Trigger.dev, Sentry). Pasos exactos en `docs/DEPLOY.md`.
- [x] CI corre en PR (trigger `pull_request` configurado; verificado en push a `main`).
- [x] Ningún secreto en el repo (gitleaks sobre todo el historial en CI).

La Etapa 1 **no se cierra** ni se taguea hasta el smoke en staging.

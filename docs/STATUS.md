# STATUS — estado por etapa con evidencias

| Etapa | Estado | Tag |
|---|---|---|
| 0 — Preparación y verificación de supuestos | ✅ Cerrada con excepciones documentadas (ADR-0004) | `stage-0-done` |
| 1 — Infraestructura inicial | ✅ Cerrada 2026-12-09: los 4 servicios responden `/health` en staging | `stage-1-done` |
| 2 — Agentes y Ops API | ✅ Cerrada 2026-12-09 | `stage-2-done` |
| 3 — Motor de investigación | 🔄 En curso: ciclo diario automático andando; faltan 3 días seguidos | — |
| 4 — Generación de productos | 🔄 En curso: fábrica implementada y probada local; falta correrla en staging | — |
| 5–14 | ⏸️ No iniciadas | — |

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

## Etapa 1 — 2026-12-08 → cerrada 2026-12-09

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
- **Staging, base de datos (2026-12-09)**: `deploy-staging` corrida `48207257947` (re-ejecutada 03:13 UTC) contra Supabase staging (pooler compartido, modo sesión): `migrations applied ["0001_extensions","0002_core_tables","0003_updated_at_and_rls","0004_views","0005_agent_tokens","0006_agent_runs_constraints"]` → `seed done`. El paso del worker falló con `Environment not found` (Trigger.dev Free no tiene entorno staging) → ADR-0007. Tras el cambio, corrida `48219953485`: build del worker OK (`Successfully built code`, 3.12 MB subidos) y Trigger.dev rechazó iniciar el deploy hasta que la organización tenga una tarjeta de verificación (OWNER_TODO #8a). Con la tarjeta cargada, el deploy falló por la zona `America/Argentina/Buenos_Aires` (Trigger.dev valida contra ICU) → `SCHEDULE_TZ = 'America/Buenos_Aires'` (ADR-0007, adenda). **Corrida `48223940797`: migraciones al día, `Deployment completed successfully`, worker versión `20261209.2` en el proyecto `proj_uzvzoyrkfsvzexkdiqra` (entorno prod = staging).** Falta confirmar en el dashboard que `worker-heartbeat` corre cada 10 min.
- gitleaks: 2 hallazgos en el historial, revisados como falsos positivos (nombres de variables vacías en §24.1 del PROMPT_MAESTRO) y registrados por fingerprint en `.gitleaksignore`; luego `no leaks found`.
- Problemas encontrados y resueltos: `default(0n)` rompe drizzle-kit (se usa `sql\`0\``); turbo en modo estricto no pasaba `TEST_DATABASE_URL` y los tests de DB se salteaban en silencio (se declaró en `turbo.json` y CI falla si falta); `setup-node@v5` activa caché de pnpm antes de que exista pnpm (desactivado); Sentry v11 reemplazó `sendDefaultPii` por `dataCollection`.

### Criterios

- [x] `pnpm test` verde (local y CI).
- [x] Migraciones aplican en DB limpia y son reversibles (test up → down total → up, y CLI en CI).
- [x] Los 4 servicios responden `/health` **en staging** — `deploy-staging` corrida `48307577523` (commit `7ef4713`, 2026-12-09 13:00 UTC), todo aprovisionado desde GitHub Actions (ADR-0008):
  - ops-api (Railway, proyecto `autonoma-staging`): `https://ops-api-production-0213bc43.up.railway.app/health` → `200 {"status":"ok","service":"ops-api","env":"staging","checks":{"db":"ok"}}`.
  - worker (Trigger.dev `proj_uzvzoyrkfsvzexkdiqra`, versión `20261209.3`, 9 variables sincronizadas): `worker-heartbeat` `COMPLETED` a las 12:13, 12:23, 12:33, 12:43 y 12:53 UTC.
  - storefront (Vercel): `https://autonoma-storefront.vercel.app/api/health` → `200 {"status":"ok","service":"storefront","commit":"7ef4713…","env":"staging"}`.
  - dashboard (Vercel): `https://autonoma-dashboard-beige.vercel.app/api/health` → `200 {"status":"ok","service":"dashboard","commit":"7ef4713…","env":"staging"}`.
  - Sentry (`printel`): proyectos `autonoma-staging-{storefront,dashboard,ops-api,worker}` creados y sus DSN cargados en cada plataforma.
- [x] CI corre en PR (trigger `pull_request` configurado; verificado en push a `main`).
- [x] Ningún secreto en el repo (gitleaks sobre todo el historial en CI).

Etapa 1 **cerrada** con tag `stage-1-done` (local: la sesión no puede pushear tags).

## Etapas 6–7 — replanteadas: venta por Shopify (ADR-0012) — 2026-12-10

- **Hecho (verificado local)**:
  - una sola marca, Dumo, asignada en código;
  - paso `page_published`: publica en la tienda Dumo y en el catálogo de Facebook & Instagram con `productSet`, con variante con bono no preseleccionada y descripción sin LLM;
  - página de descarga `/d/:orderId` en ops-api, que verifica en Shopify que la orden esté pagada y genera URLs firmadas de 600 s;
  - migración 0010 (`download_events.external_order`).
- **Pruebas**:
  - planner (publicar, reintentar, fallar, asignar marca única);
  - descripción (escape, sin prueba social, descargos);
  - descarga con Postgres real (formato, orden ajena, pendiente, cancelada, sin bono y con bono, tope de enlaces).
- **Falta**:
  - credenciales de Shopify, Página y píxel, y bloque del email (OWNER_TODO I–L);
  - primer pedido de prueba;
  - políticas legales en Shopify.

## Etapa 5 — en curso — 2026-12-09

Diseño y desvíos en **ADR-0011** (regla 13.1 en código, kit sin navegador, subdominios de `dumoshop.com` con DNS a mano, ARCA descartado).

### Hecho (verificado local)

- **`@autonoma/brand-kit`**:
  - `BrandIdentity` (zod) con contraste WCAG AA de la paleta.
  - `decideBrand` aplica la regla 13.1.
  - Logo SVG: wordmark trazado como curvas con opentype.js y las fuentes OFL de @fontsource, más un isotipo geométrico de 6 formas. Versiones claro y oscuro, favicon y apple-touch.
  - PNG rasterizados con resvg (perfil 1080 y portada 1920×1080).
  - Guía de marca en HTML sin scripts, `identidad.json` y `LEEME.txt`.
  - Todo va en un ZIP de 14 archivos.
- **Migración 0009**:
  - `brands`: `version`, `kit_asset_id`, chequeo de slug y subdominio único.
  - `human_tasks`: `dedupe_key` única, `fields` (lo que el Dueño carga) y `values`.
- **Herramientas Ops API**:
  - `brand_get`: marcas activas, o una marca con sus tareas.
  - `brand_propose`: exige evaluar cada marca activa y decide en código. Si reutiliza, asigna la marca al producto. Si crea:
    - valida paleta, palabras prohibidas y unicidad;
    - genera el kit y lo guarda en el bucket privado `brands` y en `assets`;
    - crea la marca en `pending_owner_assets` con subdominio = slug;
    - abre 3 tareas deduplicadas.
    - En ambos casos registra en `decisions` (`brand_reused` o `brand_created`).
  - `brand_submit_result`.
- **Agente `brand-designer`**: prompt en `agents/definitions/brand-designer.md`, Sonnet, tope de USD 1,5 por sesión.
- **Pipeline**:
  - El paso `brand` corre en paralelo con índice, redacción y verificación.
  - El render espera a la marca.
  - El PDF usa el nombre y los colores primario y acento de la marca.
- **Panel `/marcas`**:
  - Muestra las marcas con su paleta, tipografías, sitio, IDs y productos.
  - «Descargar kit» redirige a una URL firmada de 600 s.
  - Las tareas abiertas tienen pasos y un formulario para `meta_page_id`, `meta_pixel_id` e `instagram_user_id`.
  - Al enviar un formulario:
    - se valida contra los campos de la tarea, con Basic auth y control de `Origin`;
    - los IDs se guardan en `brands`;
    - la tarea pasa a `done` y queda en `audit_log`;
    - con Página y píxel cargados, la marca pasa a `active`.
- **Deploy**: `SUPABASE_SECRET_KEY` y `HOUSE_DOMAIN` (`vars.HOUSE_DOMAIN`, si no está vale `dumoshop.com`) van a Railway (ops-api) y a Vercel (panel).

### Pruebas

- `@autonoma/brand-kit` (9 unit):
  - regla 13.1 en todos sus casos;
  - contraste;
  - contornos sin `NaN` en las 3 fuentes;
  - SVG válidos;
  - PNG con las medidas correctas;
  - ZIP con los 14 archivos;
  - guía sin scripts ni recursos externos.
- Integración ops-api (Postgres real, 3 tests):
  - sin marcas, pide identidad;
  - rechaza una paleta sin contraste y una promesa con palabras prohibidas;
  - crea la marca: kit guardado, `assets`, 3 tareas con `meta_page_id`, `brand_created`;
  - idempotente por producto;
  - exige evaluar cada marca activa;
  - reutiliza y lo registra;
  - rechaza un nombre repetido y una entrega sin marca asignada.
- Panel (unit + integración con Postgres real):
  - escape de todo valor y de las instrucciones;
  - rechazo cross-origin (403) y de formato (400);
  - IDs guardados, tareas `done`, `audit_log` y marca `active`;
  - reenviar una tarea hecha no cambia nada.
- Pipeline: el paso `brand` se lanza junto al índice, y el render espera a la marca.

### Criterios (§23 Etapa 5)

- [ ] 1 marca creada con kit completo descargable desde el panel — implementado y probado local; pendiente en staging, con el primer producto aprobado (depende del deploy del worker, bloqueado por el límite de deploys de Trigger.dev Free).
- [x] Tareas humanas con instrucciones verificables y campos para `page_id`/`pixel_id` — validados con regex en el panel.
- [ ] Regla 13.1 aplicada y registrada en `decisions` — probado local; pendiente en staging.

## Etapa 4 — en curso — 2026-12-09

Diseño y desvíos en **ADR-0010**.

### Hecho (verificado local)

- **Generadores**: e-book en 2 estilos (`clasico` 6×9 in Lora, `moderno` A4 Inter/Montserrat) con Paged.js 0.4.3 + Chromium (índice con números de página, encabezados por capítulo, fuentes OFL embebidas, citas numeradas, sin red); planillas con exceljs 4.4.0 (fórmulas de una lista blanca, validaciones, formato condicional, hoja de instrucciones) validadas con LibreOffice headless; calendario imprimible.
- **QA determinística** (`@autonoma/product-qa`): PDF abre, fuentes embebidas, sin páginas en blanco, páginas útiles, índice = páginas reales, enlaces http(s), descargos presentes, similitud de 5-gramas, `[[CHECK]]` resueltos, citas conocidas, repetición (aviso).
- **Migración 0008** (aplicada en staging por `deploy-staging`): `products` (estilo, riesgos, fuentes), `product_components` (clave, oferta, QA), `product_sections`, `pipeline_runs` con un pipeline vivo por producto.
- **Herramientas Ops API**: `product_get_brief`, `product_set_outline`, `product_write_section`, `product_fact_report`, `product_compliance_report` y sus `*_submit_result`. Validan en el servidor largo, fuentes citables (sólo `verified`/`blocked`), citas ≤ 25 palabras, copia literal (≤ 11 palabras seguidas de un extracto y < 2 % de 5-gramas), HTML, `[[CHECK]]` y veredictos de cumplimiento.
- **Agentes** `product-architect`, `content-writer`, `fact-checker`, `compliance-reviewer` (prompts en `agents/definitions/`).
- **Pipeline** (`@autonoma/agents` `pipeline.ts`): `approved → outline_ready → content_written → fact_checked → designed → product_qa_passed → offer_set`, derivado de la base, reanudable, con tandas de ≤ 2.500 palabras, 2 sesiones en paralelo, 2 intentos por paso, una ronda de corrección de cumplimiento, ofertas por defecto (ARS 19.900 + bono ARS 5.000) y costo por producto. Aprobación con `agents:approve` / `agents-staging` modo `approve` (respeta `max_parallel_pipelines` y un pipeline por nicho).
- **Build** (`@autonoma/product-build`): arma cada componente desde el catálogo, renderiza, corre la QA, guarda en el bucket privado `products` y en `assets`; **rúbrica LLM** (Messages API, salida estructurada, promedio ≥ 4 y ningún criterio < 3).
- **Worker**: tareas `product-pipeline-advance`, `product-pipelines` (cron cada 10 min), `product-render` (`medium-1x`), `product-rubric`, `product-render-selftest` (corre después de cada deploy); imagen con `playwright()` + `aptGet(libreoffice-calc-nogui)`.

### Pruebas

- Unit de render: escape de Markdown/HTML, citas, `[[CHECK]]`, calendario; planillas (lista blanca de funciones, fórmulas que calculan y errores detectados por LibreOffice); QA sobre un PDF real.
- Integración de herramientas (Postgres real, 6 tests): brief sólo con fuentes verificadas y descargos por riesgo; arquitecto rechaza fuentes ajenas y e-books cortos; el redactor no puede tocar el índice; largo, fuente no verificada, cita larga, copia literal y HTML rechazados; verificador exige un veredicto por marca y verifica fuentes nuevas; cumplimiento con reglas de veredicto y revisiones registradas.
- Pipeline (5 unit + 5 integración): aprobación idempotente con límites; arquitecto → redactores en paralelo → **reanudación tras matar el worker en `content_written` con las mismas claves de idempotencia** → verificador → cumplimiento `fix` → corrección sólo de la sección objetada → segunda revisión → render → rúbrica → ofertas → `offer_set`; costo registrado; falla tras 2 sesiones rotas con alerta y decisión.
- Build real (Postgres + Chromium + LibreOffice): e-book de 8 secciones (≥ 20 páginas útiles con `min_useful_pages` justificado), planilla y calendario; índice coincide; descargo de finanzas presente en el PDF; archivos y `assets`; la QA falla (sin excepción) con un `[[CHECK]]` sin resolver o pocas páginas.
- Rúbrica: umbrales y esquema JSON de salida.

### Criterios (§23 Etapa 4)

- [ ] 2 productos de nichos distintos end-to-end sin intervención, cada uno con su bono — pendiente (staging; requiere `SUPABASE_SECRET_KEY`, OWNER_TODO G).
- [ ] PDFs ≥ 40 páginas útiles (o lo justificado por el architect) — validado por la QA; pendiente en productos reales.
- [ ] XLSX con fórmulas funcionando — validado con LibreOffice en tests; pendiente en el worker (selftest).
- [ ] QA ≥ 4/5 — rúbrica implementada; pendiente en productos reales.
- [ ] Similitud < 2 % — validado al guardar y en la QA.
- [ ] 100 % de `[[CHECK]]` resueltos — validado al verificar y en la QA.
- [ ] Descargos según riesgos — insertados por el sistema y verificados en el PDF.
- [ ] Costo por producto registrado — implementado (`quality_report.cost`); pendiente en staging.
- [x] Test de reanudación (matar el worker en `content_written`).
- [x] Evals de redacción (no inventar credenciales/testimonios): detector determinístico `fabricatedClaims` (`@autonoma/shared`) con set dorado `agents/evals/content-writer/claims.yaml` (19 textos que debe bloquear —testimonios, credenciales, avales, cifras de ventas/reseñas, garantías, ingresos— y 15 legítimos que debe dejar pasar, más todos los descargos) en CI; se aplica al guardar secciones (`product_write_section` y el verificador) y en la QA del producto (`no_fabricated_claims`, bloquea). Eval con modelo: `agents:eval-writer` + workflow `evals-writer` (corre sólo cuando cambia el prompt, las políticas, los modelos o el detector; tope `--max-usd`, 0,5 por defecto) con 6 briefs que tientan a inventar prueba social. Corridas reales (claude-sonnet-5-5): `48366796357` **5/6** (USD 0,081): en "Por qué tantos usan este sistema" el redactor escribió "miles de personas lo usan" (falla real detectada); se agregó al prompt del redactor qué rechaza la herramienta y que los ejemplos son hipotéticos, y el detector acepta negaciones honestas ("no vas a encontrar testimonios"). `48367266198` **6/6** (USD 0,081).

## Etapa 3 — en curso — 2026-12-09

Diseño y desvíos en **ADR-0009**.

### Hecho (verificado local)

- **Migración 0007**: `research_runs` (`run_ref` único, `agent`, checks), `sources` (`url` único, `verify_status`/`http_status`/`fetched_title`/`verified_at`), `research_findings` (único por corrida+tipo+título), `opportunities` (`key` único, `research_run_id`, `finding_ids`).
- **Verificador de fuentes** (`@autonoma/integration-research`): GET acotado (10 s, 512 KB, 5 redirecciones), protección SSRF en cada salto, comparación de títulos (≥ 60 % de palabras), estados `verified|title_mismatch|blocked|unreachable|invalid`; regla de extractos de ≤ 25 palabras. Adaptador **Mercado Libre** con endpoints públicos (verificado empíricamente desde Actions).
- **Herramientas Ops API**: `research_start_run` (run_ref del servidor), `research_save_findings` (sólo guarda hallazgos con fuente verificada; informa rechazos), `research_list_findings`, `research_get_trends` (no disponible + alerta diaria), `research_ad_intel` (snapshots manuales + estado de la API de Meta), `research_marketplace_ar`, `research_submit_result` (cuenta desde la DB), `opportunity_upsert` (total y evidencia mínima calculados en código desde `scoring.yaml`), `opportunity_submit_result`.
- **Agentes** `market-researcher` y `opportunity-analyst` (prompts en `agents/definitions/`), deployments `research-us-daily` (03:20) y `research-ar-daily` (05:20) con cron por mercado; el worker lanza al analista al cerrar cada corrida AR (`research-follow-ups` + al finalizar la sesión), con un reintento como máximo.
- **Vista** `/oportunidades` en el dashboard (HTML sin scripts, escapado, con contraseña; ver ADR-0009 §8).
- `agents-staging` modo `deployment` (dispara cualquier deployment y espera su corrida); `agents:report` muestra corridas de investigación (hallazgos, fuentes verificadas, extractos > 25 palabras, costo) y oportunidades.

### Pruebas

- Verificador: SSRF (IPs privadas, metadata, redirección a interna, puertos, credenciales), muros anti-bot, 404, no-HTML, bucles de redirección, título inventado, **página con instrucciones maliciosas** (sólo se compara el título: no altera nada).
- Integración (Postgres real): hallazgos aceptados/rechazados por estado de fuente; extracto de 26 palabras rechazado; reutilización de fuentes verificadas; corridas por agente y mercado; cierre con conteos de la DB; total ponderado con dimensiones inversas; evidencia mínima por mercado; flags bloqueantes; no se re-puntúa una oportunidad decidida; disparo del analista una vez por corrida AR con un reintento; vista con escape de HTML y contraseña.

### Staging (2026-12-09)

Corridas manuales de validación (`agents-staging` modo `deployment`, que dispara el deployment real y espera su corrida):

| Corrida | Agente / mercado | Sesión | Hallazgos | Fuentes verificadas | Extractos > 25 palabras | Costo USD |
|---|---|---|---|---|---|---|
| `us-20261209-trend-scan-5affac` (Actions `48318106830`) | market-researcher / US | `sesn_01Ck8XgLTrqMaSc51s62W2ZP` | 13 | 19 | 0 | 0,30 |
| `ar-20261209-niche-deep-dive-5bfe65` (Actions `48324203542`) | market-researcher / AR | `sesn_01CzTLCpjiAuJRBEAwVXPSPD` | 10 | 15 | 0 | 0,33 |

- **Analista disparado solo por el worker** (`research-follow-ups`, trigger `event:research_run_finished`): corrida `01a25b40-4cce`, sesión `sesn_01WQJt5yiyNvLuL1DbmkEKG5`, USD 0,65, salida válida. 4 oportunidades con las 9 dimensiones: `presupuesto-familiar-inflacion-planilla-ebook` 55,0 · `planner-tdah-adultos-organizacion-imprimible` 53,5 · `notion-plantillas-espanol-organizacion` 48,5 · `cv-ats-argentina-plantillas-guia` 47,0 (ninguna ≥ 65: no se aprueba sola). `linkResearchRuns` copió los costos a `research_runs`.
- La corrida AR usó `research_marketplace_ar` 4 veces (Mercado Libre público) y `research_get_trends` (no disponible, como se esperaba).
- Costo del ciclo diario medido: **USD 1,28** (US 0,30 + AR 0,33 + analista 0,65; topes de sesión USD 2 / 2 / 1,5).
- `deploy-staging` detectaba cambios del worker sólo contra `HEAD^`: un commit que sólo tocaba workflows dejó el worker viejo. Ahora compara contra el último deploy exitoso (`43d61d0`); worker redesplegado a mano (corrida `48318650481`).

### Criterios (§23 Etapa 3)

- [ ] 3 corridas automáticas consecutivas con ≥ 10 hallazgos con fuentes válidas cada una — pendiente. Desde 2026-12-09 la investigación corre **lun, mié y vie** (pedido del Dueño para ahorrar créditos): primeras automáticas vie 11, lun 14 y mié 16.
- [ ] ≥ 3 oportunidades por corrida con todas las dimensiones puntuadas y justificadas — pendiente.
- [ ] 0 extractos > 25 palabras — garantizado por validación (test); se verifica en el reporte.
- [ ] Costo por corrida dentro del presupuesto de sesión — pendiente (medido en `agent_runs`).
- [ ] Ninguna fuente inventada (verificador automático) — implementado y probado; se verifica en staging.
- [x] Pruebas: eval de citación (verificador + reglas de guardado), test del verificador de URLs, test de inyección.

## Etapa 2 — cerrada — 2026-12-09 (tag `stage-2-done`)

Avance local según ADR-0005 (la etapa se cierra recién después de la Etapa 1). Diseño en ADR-0005 y **ADR-0006**.

### Hecho (verificado local)

- **Ops API MCP** (`apps/ops-api`, SDK MCP v2 2.5.0, Streamable HTTP sin estado): auth Bearer por agente (`agent_tokens`, sólo HMAC), `tools/list` filtrado por scope, 403 auditado fuera de scope, `idempotency_key` obligatorio con reproducción idempotente vía `audit_log`, kill switch que deniega herramientas externas (423 `denied: kill_switch`, falla cerrado), errores de entrada 400. Herramientas: `memory_search`, `decision_log`, `alert_raise`, `human_task_create`, `echo_submit_result`, `ceo_submit_result`. JSON Schemas de salida en `agents/schemas/` generados desde zod (test de desincronización).
- **Scopes por agente** en `agents.yaml` (`ops_tools` + `submit_tool`, tabla §7.2/§8.3) + agente `smoke`.
- **AgentRunner** (`@autonoma/integration-anthropic`): Managed Agents (sesión con presupuesto en centavos, metadata, lectura de eventos y uso; costo = `list_cost` × 10 000 micros) y Agent SDK (`tools: []`, sólo `mcp__ops__*`, `maxBudgetUsd`).
- **`@autonoma/agents`**: render del proyecto `ant apply` por entorno (agentes con modelo/effort desde `models.yaml`, toolset MCP con sólo sus herramientas y `always_allow`, entorno de red limitada al host de la Ops API, vault por agente, deployment diario de `smoke` con presupuesto); provisión de tokens al vault (`static_bearer`, rotación sin imprimir el token); ciclo de corridas (`startManagedRun`, `finalizeSession` con validación del submit contra `audit_log` y un único empujón, `reconcileManagedRuns`, `runSdkAgent` con token efímero).
- **Webhook** `POST /internal/anthropic/webhook` en ops-api: firma verificada con el SDK, encola `agent-session-finalize` (Trigger.dev, idempotente por evento), deduplica en `audit_log`, alerta `deployment_run.failed`.
- **Worker**: tareas `agent-session-finalize`, `agent-runs-reconcile` (cada 10 min, `7-59/10`) y `agent-run` (managed|sdk); config y prompts empaquetados con `additionalFiles`.
- **Migraciones** 0005 (`agent_tokens`) y 0006 (`agent_runs`: `nudged_at`, único por `session_id`, checks).
- Prompts: contrato §8.4 (`agents/prompts/shared/policies.md`), `smoke`, `ceo` mínimo. Runbooks `managed-agents-caido.md` y `modelo-ia-retirado.md`.

### Evidencia

- `pnpm turbo run build lint typecheck test` → 92/92 tareas OK; **76 tests** (shared 11, config 9, db 8, integration-anthropic 8, agents 11, ops-api 21, worker 4, storefront 2, dashboard 2), los de DB contra Postgres 16 + pgvector real.
- Criterios cubiertos por tests de integración: cliente MCP real llama 2 herramientas y ambas quedan auditadas; token sin scope → 403 auditado; kill switch → `denied` en externas, las internas siguen; corrida validada en `agent_runs` con tokens y costo; sesión de deployment adoptada; empujón único y luego `failed` + alerta; submit no registrado o de otro agente → inválido; mismo flujo con runtime `sdk` y token efímero revocado al terminar; webhook con firma Standard Webhooks real aceptado y firma falsa rechazada.

### Staging (2026-12-09)

- Workflow manual `agents-staging` (ADR-0008): resuelve la URL de ops-api y la sal desde Railway, renderiza, `ant apply` (ant 2.17.0, binario oficial), provisiona tokens y corre `smoke` (managed y sdk). El `claude-lock.json` se commitea solo a `main` (`agents/build/staging/`).
- Plan (corrida `48309108528`): 6 recursos a crear (environment `cloud-default` con red limitada a `ops-api-production-0213bc43.up.railway.app`, 2 vaults, agentes `ceo`/`smoke`, deployment `smoke-daily`); `vault_ids` por ruta se resuelve en el apply.
- Apply (corridas `48309330210` y `48309688901`): environment `env_01XLTQfLSn7sKzFyAXV7A12F` y vaults `vlt_011ChrD9iNme1ffGRPEhAaQv` (ceo), `vlt_011ChrD9isni4eBPuZsipY7D` (smoke) creados y en el lock. **Crear agentes falla con `400 Your credit balance is too low`**: la cuenta de Anthropic está en evaluación sin créditos (OWNER_TODO F). Los 3 recursos de la primera corrida (lock perdido) se archivaron con `agents:archive`.
- Problemas resueltos: pnpm 10 pasa `--` a los scripts (`scriptArgv`); `ant` 2.17 exige Go 1.26 para `go install` (se usa el binario); el artifact de Actions no se puede bajar desde la sesión (el workflow commitea el lock).

### Corridas reales en staging (con créditos, 2026-12-09)

- Corrida `48311289284`: primera `smoke` managed manual (`sesn_016hBsrngh1zfA75on5a2rNk`) y sdk válidas.
- Corrida `48312231345` destapó dos fallas, corregidas en `791f6b7`:
  1. **Submit reutilizado**: una corrida que repetía la `idempotency_key` de una anterior recibía la respuesta reproducida por la Ops API y quedaba "válida" sin haber entregado nada nuevo. Ahora `checkSubmit` exige que la fila `ok` de `audit_log` sea de esta corrida (`created_at ≥ started_at − 60 s`). Las corridas manuales llevan una referencia única, y el deployment usa fecha más sufijo aleatorio. Test de integración del caso.
  2. **SDK sin herramientas**: la corrida terminó sin llamar a ninguna herramienta. Ahora el runner despierta la Ops API (`/health`, hasta 90 s, porque Railway Free la duerme), carga las herramientas MCP desde el turno 1 (`alwaysLoad`, que también espera la conexión) y, si el servidor `ops` no conectó, falla con `ops mcp server <estado> at start`. `agents:report` muestra el error de cada corrida.
- Evidencia final (corridas `48313403935` y `48313954040`, reporte `agents:report`):

| Run | Disparo | Runtime | Sesión | Herramientas auditadas | Tokens in/out | Costo USD |
|---|---|---|---|---|---|---|
| `01a25b05-5429` | deployment `depl_01YW4hXWChUbWJHX914cMYez` (`drun_01Wedgc1fY8Bd1GVeKen5pJV`) | managed | `sesn_01LXLo9zuKrbacpQFqw8HvsQ` | `memory_search:ok`, `echo_submit_result:ok` | 8 / 736 | 0.0000* |
| `01a25b04-cb54` | manual | managed | `sesn_014bS4QxCk2Q8zqeByYqe1Ej` | `memory_search:ok`, `echo_submit_result:ok` | 8 / 421 | 0.0000* |
| `01a25b02-09e3` | manual | sdk | `5c7c4203-…` | `memory_search:ok`, `echo_submit_result:ok` | 1201 / 373 | 0.0010 |

\* Managed Agents informa `list_cost` en centavos enteros: una sesión de menos de un centavo figura 0. Las de investigación (Etapa 3) cuestan dólares y sí se ven.

- Control negativo: la corrida `01a25b02-695e` (deployment que repitió la referencia del día) quedó `failed` con `submit not recorded as ok by the Ops API during this run`, que es lo esperado.

### Criterios (§23 Etapa 2)

- [x] Una sesión `smoke` por deployment y otra manual completan en Managed Agents, llaman 2 herramientas y quedan validadas en `agent_runs` con tokens y costo (tabla de arriba).
- [x] Un agente sin scope recibe 403 (test de integración con cliente MCP real).
- [x] Con kill switch activo, las herramientas de escritura externa responden `denied` (test).
- [x] Con `AGENT_RUNTIME=sdk` el mismo flujo funciona: corrida real `01a25b02-09e3` en staging.

### Textos legales y botón de arrepentimiento (ADR-0013) — 2026-12-10

- ops-api `GET/POST /arrepentimiento`: sin login, guarda en `regret_requests`, muestra el código `ARR-XXXX-XXXX` al instante y lo manda por email (Resend) al cliente y al Dueño. Test de integración: 3 casos.
- Shopify: `setPolicy`, `upsertPage` y `ensureMenuLink` (footer). `legalDocs()`/`syncShopLegal()` en product-build. El worker los sincroniza antes de listar y bajo demanda con `shop-legal-sync`.
- `@autonoma/integration-email`: `resendMailer` (verificado 2026-12-10).
- Worker deployado al fin (corrida `48452149674`). **Render selftest OK**: Chromium, fuentes y LibreOffice en la imagen.
- Aprobación del primer producto (`presupuesto-familiar-inflacion-planilla-ebook`): la corrida anterior falló por falta de `approve_reason`; se re-despachó con motivo.

### Lote del Dueño 2026-12-10 (Shopify, Meta, MP)

- Shopify: app «autonoma» instalada con `SHOPIFY_CLIENT_ID/SECRET` en staging. Faltan los 3 scopes legales: mientras falten, el worker deja el listado **en espera** (no cuenta como intento).
- Meta: Página 1429310930272230 y píxel 1189512626834780 en `defaults.yaml` (`seller`). El seed los carga en la marca `dumo`, cierra sus 2 tareas y la activa.
- Mercado Pago activo en el checkout de Shopify.

## Etapa 9 — compra de medios (ADR-0014) — 2026-12-10

- `packages/governor`: reglas puras con 13 tests (tope diario USD 20, mensual, campañas por día, tests simultáneos, +30%/24 h, tope de test, aprobación del Dueño, cortes, CPA de equilibrio).
- `packages/integrations/meta`: MarketingApi v26.0 (verificada 2026-12-10), errores clasificados y token sólo en el header. 3 tests.
- `packages/ads`: `launchTest` (PAUSED → verificación → gates → ACTIVE → verificación) y `governorWatch` (insights, cortes, kill switch). 4 tests de integración con Postgres real y Meta falsa:
  - el segundo producto se achica a USD 10 y el tercero se deniega por el tope;
  - un error de verificación no hace loop;
  - un anuncio con 1,5× CPA sin ventas se pausa;
  - el kill switch pausa todo.
- Creatividades estáticas sin IA (3 ángulos × 2 formatos) e imagen de producto para Shopify.
- Worker: `meta-launch-test` (después de publicar), `meta-launch-pending` (cada 2 h) y `governor-watch` (cada hora).
- Cuenta «Dumo shop»: ACTIVE, USD, con medio de pago, mínimo diario USD 1 (leído con la herramienta de Meta Ads). Verificación de identidad en curso: si Meta la exige, la campaña queda bloqueada con alerta, sin loop.

### Primer producto — falla de cumplimiento y reintento (2026-12-10)

- `presupuesto-familiar-inflacion` quedó `failed` en `fact_checked` con «compliance still asks for fixes after 2 rounds». Tenía 32/32 secciones verificadas.
- Causa de fondo:
  - el resumen que leía compliance-reviewer no incluía el `spec` de la planilla ni del calendario, que se generan por código en el paso de diseño, después de cumplimiento;
  - tampoco incluía el `bump_pitch`.
  - Por eso los marcó como «entregable no verificable» (major) en cada ronda.
  - El resto eran correcciones de fuentes y marcadores `[[CHECK]]`.
- Corrección (45c9911):
  - el resumen ahora incluye `offer` y el `spec` de los componentes generados;
  - el prompt aclara que lo `minor` solo no justifica `fix`;
  - máximo 3 rondas;
  - `agents:retry` (modo `retry` de agents-staging) reabre el producto donde se cortó, conserva el texto y reinicia las rondas.
- Falso positivo del detector de afirmaciones: «No promete resultados garantizados». Ahora ignora las garantías negadas (9dc8069).
- Tienda: políticas, página y enlace del botón de arrepentimiento verificados en Shopify (Admin API, 2026-12-10).

### Primer producto — planillas con #NAME? (2026-12-10 17:50Z)

- Cumplimiento pasó en la ronda 2 del reintento `01a260b5`; el render falló en QA determinístico: `planilla-presupuesto` 35 y `planilla-cuotas` 91 celdas `#NAME?`.
- Causa: las fórmulas nombraban columnas por su clave (`real-previsto`, `IF(n=0,0,total/n)`), que LibreOffice no conoce. `checkFormula` dejaba pasar cualquier palabra.
- Arreglo (62b1f49): `resolveColumnKeys` en `@autonoma/product-spec` convierte una clave de la tabla en la celda de esa columna en la misma fila (`real` → `D{r}`); el armado de la planilla la aplica, y el esquema rechaza cualquier otro nombre suelto (`unknownName`). Tests con LibreOffice: 6/6.
- El deploy del worker chocó con el límite de deploys de Trigger.dev ("deploy limit for now"). Para no esperarlo, `agents:retry` (9b37537) reescribe las fórmulas guardadas a referencias de celda antes de reabrir: 3 + 3 fórmulas reescritas, pipeline `01a2611a` reabierto en `fact_checked`.

### Primer producto publicado (2026-12-10 18:47Z)

- El reintento `01a2611a` falló sin renderizar: `retryPipeline` no limpiaba el `quality_report.deterministic` fallido y el planner volvía a fallar. Arreglo be5abd2: el reintento borra los chequeos con `passed=false` (deterministic, rubric, listing); test de integración actualizado.
- Pipeline `01a26142`: render + QA ✅ → designed → rubric 4.17 → offer_set → publish → `page_published`, estado `live`. Costo IA del pipeline: USD 0.11 (sin contar las sesiones de agentes).
- Shopify (MCP): «Presupuesto Familiar con Inflación: Planilla + Guía», ACTIVE, `https://dumora.store/products/presupuesto-familiar-inflacion`, variantes «Versión completa» ARS 19.900 y «con bono» ARS 24.900.
- Falta la campaña de Meta: bloqueada por «API access blocked» (OWNER_TODO 21b). Se lanza sola (`meta-launch-pending`) cuando el Dueño levante el bloqueo.

### Bloqueos 2026-12-10 tarde

- Meta: el token del system user recibe «API access blocked» (código 200) en todas las llamadas desde ~15:30 UTC (meta-preflight 48587754296). El conector Ads MCP no está habilitado para «Dumo shop» (rollout gradual de Meta). La campaña queda en espera hasta que el Dueño levante la restricción (OWNER_TODO 21b).
- Producto: falló en la ronda 3 de cumplimiento (1 major + 8 minor) porque el límite de 5 rondas (c19c00c) no se había deployado (deploy salteado). Se redeploya el worker y se reabre.
- Cumplimiento ahora acota promesa, bump y spec con `product_revise_offer` (abfe933). Las observaciones mayores bajaron de 13 a 1 entre las rondas 1 y 3.

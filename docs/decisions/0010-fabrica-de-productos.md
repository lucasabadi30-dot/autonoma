# ADR-0010 — Fábrica de productos (Etapa 4): pipeline derivado de la base, render en el worker y QA

- **Estado**: aceptado — 2026-12-09
- **Contexto**: Etapa 4 de §23. Desde una oportunidad aprobada hay que producir un producto completo listo para vender: un e-book principal, sus complementos y el bono del checkout (§12.6). Criterios: 2 productos de nichos distintos sin intervención, PDFs de 40 o más páginas útiles, XLSX con fórmulas que calculan, rúbrica de 4/5 o más, similitud menor al 2 %, todos los `[[CHECK]]` resueltos, descargos según riesgos y costo registrado por producto. Prueba exigida: matar el worker en `content_written` y verificar que retoma.

## Fuentes verificadas

- Trigger.dev v4, docs consultadas el 2026-12-09:
  - `build.external`: excluye paquetes del bundle; quedan en un `package.json` generado, con la misma versión que en `node_modules`.
  - `playwright()` de `@trigger.dev/build/extensions/playwright`: `browsers`, `headless` y la `version` que detecta de las dependencias.
  - `aptGet({ packages })` de `@trigger.dev/build/extensions/core`.
  - Máquinas: `medium-1x` es 1 vCPU / 2 GB y se fija con `machine` en la tarea.
  - La doc no dice si los archivos internos de un paquete externo se pueden leer en runtime. Por eso hay un autodiagnóstico después de cada deploy (decisión 5).
- Paged.js 0.4.3 (MIT), exceljs 4.4.0 (no calcula fórmulas), LibreOffice 24.2 headless (recalcula con `--convert-to xlsx`) y pdfjs-dist 6.5.438: probados localmente, detalle en `docs/STATUS.md`.
- SDK `@anthropic-ai/sdk` 1.18.0: `messages.parse` con `output_config.format = zodOutputFormat(...)` y `output_config.effort`, verificado en los tipos del paquete instalado.
- Supabase Storage: ver `docs/integrations/supabase.md` (verificado el 2026-12-09).

## Decisiones

1. **El estado del pipeline se deriva de la base.**
   - `@autonoma/agents` expone `planPipeline(facts)`: una función pura que decide la próxima acción leyendo hechos de la base:
     - secciones y su estado;
     - `agent_runs` etiquetados con `pipeline_run_id`, `step`, `round` y `section_keys`;
     - el reporte de cumplimiento con las revisiones de las secciones objetadas;
     - `quality_report.deterministic` y `quality_report.rubric`;
     - las ofertas.
   - `advancePipeline` aplica las transiciones dentro de una transacción con un lock consultivo por pipeline. El trabajo externo (sesiones de agentes, render, rúbrica) se encola **después** del commit, con claves de idempotencia que arma el planificador: `pl-<run>-<step>-r<round>-<primera sección>-a<intento>`.
   - Si el worker muere a mitad de camino, el siguiente avance (por el cron `product-pipelines` cada 10 min o al terminar una sesión) vuelve a planificar y produce las mismas claves, y Trigger.dev deduplica. El test de integración mata el worker en `content_written` y verifica que retoma con claves idénticas.
2. **Estados y límites.** Se recorre `approved → outline_ready → content_written → fact_checked → designed → product_qa_passed → offer_set`, que es el alcance de esta etapa. Reglas:
   - Redacción y verificación van en tandas de 2.500 palabras objetivo como máximo (`product.yaml`), con hasta 2 sesiones en paralelo sobre secciones disjuntas.
   - Cada paso, ronda y sección tiene como máximo 2 intentos. Después el pipeline pasa a `failed` y genera una alerta y una entrada en `decisions` para el CEO.
   - Cumplimiento: `pass` sigue adelante; `fix` vuelve a redactar y verificar **solo** las secciones objetadas, en una única ronda de corrección (`maxComplianceRounds = 2`); `block` falla. Una corrección cuenta como aplicada cuando la `revision` de la sección supera la que registró el revisor.
   - Ofertas por defecto (§12.6), deterministas: principal a ARS 19.900 con los componentes `main`, y bono a ARS 5.000 con el componente `bump`. Montos en `bigint` centavos.
   - Aprobar una oportunidad respeta `max_parallel_pipelines` y un pipeline vivo por nicho. Se hace con `agents:approve` o con el modo `approve` del workflow `agents-staging`, y queda en `decisions`. En una etapa posterior lo decide el CEO.
3. **Contenido validado en la Ops API, no en el prompt.**
   - `product_write_section` rechaza:
     - un largo fuera del 60–150 % del objetivo;
     - HTML;
     - citas a fuentes que no son `verified` o `blocked` del producto;
     - citas textuales de más de 25 palabras;
     - más de 12 palabras seguidas copiadas de un extracto;
     - 5-gramas compartidos por encima del 2 %.
   - `product_fact_report` exige un veredicto por cada `[[CHECK]]` y el texto sin marcas, y verifica las fuentes nuevas antes de que se puedan citar.
   - Fallo encontrado por los tests y corregido: un redactor podía citar una fuente con `title_mismatch` que estaba en `products.source_ids`.
4. **Render y QA determinística en `@autonoma/product-build`.** Arma cada componente desde el catálogo:
   - e-book (2 estilos) → Paged.js + Chromium;
   - planilla → exceljs + recálculo en LibreOffice;
   - calendario → HTML → PDF.

   La QA de §12.5 verifica: el PDF abre, fuentes embebidas, sin páginas en blanco, páginas útiles, índice que coincide, enlaces http(s), descargos según `risk_flags`, similitud, `[[CHECK]]` resueltos y citas conocidas.
   - Los archivos van al bucket privado `products` (`p/<producto>/v<versión>/<componente>.<ext>`) y quedan registrados en `assets`.
   - Las páginas útiles mínimas son `min_useful_pages` del índice (con justificación) o 40 para el e-book principal. Los bonos deben llegar al 60 % de lo planificado.
   - Si no hay `SUPABASE_SECRET_KEY`, el render se posterga y no cuenta como intento.
   - Hallazgo al implementar: pdf.js extrae ligaduras ("ﬁ"), así que el texto se normaliza con NFKC, y los descargos se imprimen sin guiones de corte.
5. **Imagen del worker.**
   - `playwright({ browsers: ['chromium'] })` y `aptGet({ packages: ['libreoffice-calc-nogui'] })`.
   - Quedan como `external` playwright, pdfjs-dist y exceljs (import estático). Paged.js y las fuentes @fontsource se leen con `createRequire` en runtime: el bundler no los sigue, así que se instalan con `additionalPackages` y versión fija (lo pidió el build del primer deploy).
   - `product-render` corre en `medium-1x` con `retry: 1`, porque los intentos los cuenta el pipeline.
   - Después de cada deploy, `scripts/render-selftest.mjs` dispara `product-render-selftest` (PDF de 3 o más páginas con fuentes embebidas y XLSX recalculado). Si el bundle no encuentra Paged.js o las fuentes, falla ahí y no en un producto real.
6. **Rúbrica LLM (§12.5)**: una sola llamada a la Messages API con el modelo `writer`, con salida estructurada validada por el SDK y otra vez en código (enteros de 1 a 5). Aprueba con promedio de 4 o más y ningún criterio por debajo de 3. El texto del producto se trata como dato.
7. **Costo por producto**: al pasar a `product_qa_passed` se guarda `quality_report.cost`, que es la suma de `agent_runs.cost_usd_micros` del pipeline más la rúbrica. La conversión a ARS y `cost_entries` llegan con `fx-rates` y `ai-costs-ingest` (§9.2).

## Consecuencias

- Agentes nuevos en Managed Agents: `product-architect`, `content-writer`, `fact-checker` y `compliance-reviewer`. Se aplican y se les cargan tokens con el modo `approve`.
- Estimación por producto (precios de `models.yaml`): unas 12 sesiones de redacción y verificación para un e-book de 11.000 palabras, más arquitecto, cumplimiento y rúbrica. Se mide en staging y se registra en `docs/STATUS.md`.
- **Ajuste de costos (2026-12-09, pedido del Dueño)**: no hay forma gratuita de que los agentes trabajen solos (la suscripción de Claude no sirve para un sistema desatendido; hace falta la API). Se bajan modelos donde la calidad no depende del mejor: `market-researcher` y `fact-checker` → `checker` (Haiku 5.5); `opportunity-analyst` y `product-architect` → `writer` (Sonnet 5.5). `content-writer` sigue en Sonnet (texto que lee el cliente) y la rúbrica frena productos flojos. Se mide en staging y se revierte por agente si la calidad cae.
- Pendiente del Dueño: `SUPABASE_SECRET_KEY` como secret del environment `staging` (OWNER_TODO G). Sin esa clave el pipeline llega hasta `fact_checked` y espera.

# ADR-0009 — Motor de investigación (Etapa 3): verificación de fuentes, run_ref del servidor y costos

- **Estado**: aceptado — 2026-12-09
- **Contexto**: Etapa 3 de §23. Los criterios exigen hallazgos con fuentes válidas, ninguna fuente inventada (un verificador visita cada URL y compara el título), extractos de 25 palabras como máximo, oportunidades con todas las dimensiones puntuadas y corridas automáticas diarias. El Dueño pidió cuidar el gasto: tiene USD 20 de créditos de Anthropic.

## Fuentes verificadas (2026-12-09)

- Mercado Libre: prueba empírica desde GitHub Actions (workflow `integration-probes`, detalle en `docs/integrations/research.md`). Sin app, `sites/MLA/search` y `trends/MLA` responden 403; `domain_discovery/search` y `categories/{id}` responden 200.
- Google Trends API: alfa con acceso por solicitud (2026-12-08). Meta Ad Library API: no sirve para anuncios comerciales de EE.UU./AR (§10.6).
- Claude Agent SDK 0.3.337 (`sdk.d.ts`): `alwaysLoad` en servidores MCP HTTP (herramientas en el primer turno y espera de conexión, tope de 5 s); `system/init` informa el estado de cada servidor MCP.

## Decisiones

1. **Verificación de fuentes en la Ops API, sincrónica.** `research_save_findings` visita cada URL antes de guardar. El verificador (`@autonoma/integration-research`) hace un GET (no HEAD, que muchos servidores responden mal) con un tope de 10 s, 512 KB y 5 redirecciones. Bloquea SSRF en cada salto: solo http(s) en los puertos 80/443, sin credenciales en la URL, y todas las IPs resueltas tienen que ser públicas. Compara el título citado con `<title>`, `og:title` y `twitter:title`: coincide si aparece el 60 % o más de las palabras significativas. Estados posibles:

   | Estado | Significado |
   |---|---|
   | `verified` | la página existe y el título coincide |
   | `title_mismatch` | la página existe, pero el título no coincide |
   | `blocked` | la página existe, pero no se puede comparar (muro anti-bot o contenido que no es HTML) |
   | `unreachable` | la página no responde o no existe |
   | `invalid` | la URL no pasa las reglas anteriores |

   - Solo se guarda un hallazgo que tenga **al menos una fuente `verified`**. Las fuentes que no coinciden quedan registradas, pero no se asocian al hallazgo.
   - Las fuentes verificadas en los últimos 7 días no se vuelven a visitar.
   - Riesgo aceptado: DNS rebinding entre la resolución y el fetch. Se mitiga con timeouts cortos, sin cookies ni credenciales y leyendo solo el título.
2. **El servidor genera el `run_ref`.** Se agrega la herramienta `research_start_run` porque el agente no sabe con certeza la fecha y un `run_ref` repetido reutilizaría un submit, igual que pasó con el smoke en la Etapa 2. El formato es `<mercado>-<AAAAMMDD Buenos Aires>-<tipo>-<6 hex>`. También se agrega `research_list_findings`, que permite al investigador AR partir de la corrida de EE.UU. y al analista citar `finding_id` reales.
3. **Los totales los calcula el código.** `opportunity_upsert` exige exactamente las dimensiones de `scoring.yaml`, cada una con justificación. En las dimensiones `inverse` el agente informa el **nivel** de lo malo y el código lo invierte (10 − nivel). La evidencia mínima se lee de `scoring.yaml` (`min_findings`, `evidence_market`), con este criterio:
   - `ar_demand`: 2 hallazgos AR.
   - `us_market_proof`: 3 hallazgos US.
   - `local_competition`: 1 hallazgo AR.
   - `ars_price_viability` y `expected_ad_cost`: 1 hallazgo cada una.

   Solo cuentan los hallazgos con fuente verificada. `meets_threshold` se informa, pero aprobar le corresponde al CEO.
4. **Flujo diario:**
   - 03:20 corre `research-us-daily` (prueba de mercado).
   - 05:20 corre `research-ar-daily` (demanda y competencia AR para los nichos de EE.UU.).
   - Al cerrar la corrida AR, el worker lanza `opportunity-analyst` una vez por corrida, con un solo reintento si falla. Lo hace por dos caminos: al finalizar la sesión, y con la tarea `research-follow-ups` (a los :13 y :43 de cada hora) como red de seguridad.
   - La idempotencia se garantiza con `agent_runs.input.research_run_ref` y con la clave de Trigger.dev `analyst-<run_ref>-<intento>`.
5. **Mercado Libre, solo con endpoints públicos.** La herramienta `research_marketplace_ar` (agregada al catálogo de §7.2) informa en qué categorías cae una búsqueda y cuántas publicaciones tiene cada una, como proxy de la oferta local. Búsqueda con precios y tendencias requieren una app registrada (OWNER_TODO 26).
6. **Tendencias y anuncios, deshabilitados de forma explícita.** `research_get_trends` responde `available: false` con el motivo y levanta una alerta `info` por día. `research_ad_intel` solo devuelve observaciones cargadas por personas (corridas `ad_scan` de `human:*`). No se hace scraping de Meta.
7. **Presupuestos por sesión bajados mientras los créditos sean pocos:** `market-researcher` USD 2 (§8.3 decía 4) y `opportunity-analyst` USD 1,5 (decía 3). Se suben con datos reales de costo por corrida.
8. **La vista del panel queda protegida.** `/oportunidades` en el dashboard es HTML generado en el servidor, sin scripts y con todo escapado. La protege una autenticación básica contra `DASHBOARD_PASSWORD`; sin contraseña responde 503. La contraseña la genera `deploy-staging` una sola vez y queda en Vercel, donde el Dueño la ve en el proyecto `autonoma-dashboard` → Settings → Environment Variables. `DATABASE_URL` se carga en Vercel como `sensitive`. El login real del Dueño con Supabase Auth y RLS llega en la Etapa 11.

## Consecuencias

- Costo diario esperado en staging: hasta USD 2 + 2 + 1,5 = **USD 5,5 por día como tope**. El costo real se mide en `agent_runs` y en `research_runs.cost_usd_micros`. Con USD 20 de créditos alcanzan para validar la etapa (3 días). Después hay que decidir la frecuencia según el costo medido (OWNER_TODO).
- Un hallazgo cuya única fuente bloquea robots (Amazon, Reddit, a veces Etsy) no se guarda: el agente tiene que sumar una fuente verificable.
- La Ops API hace requests salientes a URLs elegidas por agentes, siempre a través del verificador con protección SSRF.

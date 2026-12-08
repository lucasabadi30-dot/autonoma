# STATUS — estado por etapa con evidencias

| Etapa | Estado | Tag |
|---|---|---|
| 0 — Preparación y verificación de supuestos | 🟡 En curso (bloqueada parcialmente por red) | — |
| 1–14 | ⏸️ No iniciadas | — |

## Etapa 0 — 2026-12-08

### Hecho (con evidencia)

- `docs/PROMPT_MAESTRO.md` guardado sin modificar.
  ```
  $ sha256sum docs/PROMPT_MAESTRO.md <upload original>
  f6a12cf6078ae15c2912bfcf1c8740b3a249d2c3529f022d9c180794b6f1fcd8  docs/PROMPT_MAESTRO.md
  f6a12cf6078ae15c2912bfcf1c8740b3a249d2c3529f022d9c180794b6f1fcd8  <upload original>
  ```
- `docs/integrations/anthropic.md` — **verificado** (Managed Agents, Agent SDK, `ant apply`, modelos y precios) contra la referencia oficial y `code.claude.com`.
- ADR-0001 (arquitectura) y ADR-0002 (11 discrepancias con la documentación de Anthropic y su resolución).
- `docs/OWNER_TODO.md` con 27 tareas ordenadas por bloqueo.
- 18 fichas de integración creadas con la lista exacta de supuestos a confirmar.

### Pendiente / bloqueado

- **Verificación de 18 integraciones no-Anthropic**: la red de la sesión bloquea sus hosts de documentación.
  ```
  $ curl -s -o /dev/null -w "%{http_code}" https://www.mercadopago.com.ar/developers/es/docs
  000   [agent-proxy] www.mercadopago.com.ar:443 — connect_rejected, HTTP 403
  (idem developers.facebook.com, trigger.dev, ai.google.dev, www.remotion.dev)
  ```
  → OWNER_TODO #2.
- ~~Sin repositorio remoto~~ → resuelto: `lucasabadi30-dot/autonoma`, push verificado (`git ls-remote` → `refs/heads/main` = `5b1055e`).

### Criterios de aceptación de la Etapa 0

- [ ] Cada integración con versión/endpoint/permisos/límites/fecha — **2 completas** (Anthropic, Remotion), **4 parciales** (Mercado Pago, Meta, Trigger.dev, Supabase), 13 pendientes.
- [x] Lista de tareas del Dueño ordenada por bloqueo.
- [x] ADR-0001 creado y discrepancias registradas (las de Anthropic).

**La Etapa 0 NO está cerrada** (sin tag `stage-0-done`).

### Actualización 2026-12-08 (más tarde)

- Environment `autonoma` creado (aprobado por el Dueño) con 20 hosts de documentación; `curl` ya llega (WebFetch todavía no: se usa `curl` + extracción de texto local).
- Verificado: webhooks de Mercado Pago, versiones de Meta, planes de Trigger.dev, límites de Supabase, licencia de Remotion → ADR-0003.
- Faltan hosts: `aistudio.google.com`, `developers.openai.com` (docs migradas). Meta renderiza su doc por JS → hace falta Playwright para leerla.

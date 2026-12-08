# STATUS — estado por etapa con evidencias

| Etapa | Estado | Tag |
|---|---|---|
| 0 — Preparación y verificación de supuestos | ✅ Cerrada con excepciones documentadas (ADR-0004) | `stage-0-done` |
| 1 — Infraestructura inicial | 🟡 En curso: parte local (sin cuentas) | — |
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

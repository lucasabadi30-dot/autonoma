# Runbook — Modelo de IA deprecado o retirado

**Síntomas**: alerta de deprecación (30 días antes, §22) desde `models.yaml → deprecations`; errores 400/404 `model not found` en `agent_runs.error`; aviso de Anthropic por email o en la página de deprecaciones.

## 1. Confirmar
1. Página oficial de deprecaciones de modelos (platform.claude.com/docs → Model deprecations) y precios vigentes.
2. Qué alias de `packages/config/models.yaml` usa el modelo (`strategic`, `writer`, `checker`) y qué agentes dependen de cada alias (`agents.yaml`).

## 2. Cambiar el modelo (único lugar: `models.yaml`)
1. Editar `llm.<alias>.model` con el reemplazo recomendado. Revisar `effort` (no todos los modelos lo aceptan; nunca `temperature/top_p/top_k` ni `tool_choice` forzado, ADR-0002).
2. Actualizar `pricing_usd_per_mtok` con el precio oficial del nuevo modelo y la fecha de verificación en `docs/integrations/anthropic.md`.
3. `pnpm test` (valida `models.yaml`).
4. Re-render y apply por entorno (ADR-0006):
   ```bash
   pnpm --filter @autonoma/agents agents:render -- --env staging --ops-url <url>
   (cd agents/build/staging && ant apply --yes .)
   ```
   Un cambio de `model.id` sin `effort` vuelve al default del modelo: el render siempre manda `effort` si está en `models.yaml`.
5. Correr `smoke` y un agente afectado en staging; comparar costo/tokens en `agent_runs` con la semana anterior.
6. Repetir en producción. Registrar en `docs/STATUS.md` y, si cambia el comportamiento, ADR.

## 3. Si ya se retiró (fallando ahora)
Mismo procedimiento, priorizando staging → producción en el día. Mientras tanto, pausar los deployments de los agentes afectados para no acumular fallas y alertas.

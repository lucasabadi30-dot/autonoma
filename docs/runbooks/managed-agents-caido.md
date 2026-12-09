# Runbook — Managed Agents caído o degradado

**Síntomas**: alertas `agent_run_failed` en serie; `agent-run` falla al crear sesiones (5xx/529 de la API); sesiones que quedan en `rescheduling`; `deployment_run.failed` repetidos; status de Anthropic con incidente en Managed Agents.

## 1. Confirmar
1. Revisar https://status.anthropic.com (componente Managed Agents / API).
2. En la DB: `select status, error, count(*) from agent_runs where created_at > now() - interval '2 hours' group by 1,2;`
3. Logs del worker (Trigger.dev → `agent-run`, `agent-session-finalize`, `agent-runs-reconcile`).

## 2. Mitigar: pasar al runtime del Agent SDK (ADR-0001/0006)
El mismo flujo agente → Ops API → DB corre en el worker con el Agent SDK.
1. En Trigger.dev (entorno afectado) setear `AGENT_RUNTIME=sdk` y verificar que existan `OPS_API_URL` y `OPS_API_TOKEN_SALT` (el worker emite un token efímero por corrida y lo revoca al terminar).
2. Redeploy del worker no hace falta: las variables se leen al arrancar cada run nuevo. Si alguna corrida quedó a mitad, se registra como `failed` y se relanza.
3. Pausar los scheduled deployments en Console (o `ant beta:deployments pause`) para que no sigan fallando. Mientras dure el desvío, las corridas necesarias se disparan a mano con la tarea `agent-run` del worker (hoy no hay crons de agentes en el worker; si el corte dura más de un día, evaluar agregarlos).
4. Probar con `agent-run` `{agent: "smoke", trigger: "manual", message: "prueba sdk"}` y verificar en `agent_runs` una fila `runtime='sdk'`, `status='succeeded'`, `output_valid=true`, con tokens y costo.

**Importante**: el Agent SDK corre en el worker, sin el sandbox de Managed Agents. Sólo usarlo para agentes cuyas herramientas son de la Ops API (todas pasan por scopes, gobernador y kill switch). El presupuesto se aplica con `maxBudgetUsd`.

## 3. Volver
1. Con el servicio estable ≥ 1 h: `AGENT_RUNTIME=managed`, reanudar deployments, correr `smoke` manual.
2. El reconcile adopta las sesiones que hayan quedado abiertas.
3. Registrar el incidente en `docs/STATUS.md` (fecha, duración, corridas afectadas, costo).

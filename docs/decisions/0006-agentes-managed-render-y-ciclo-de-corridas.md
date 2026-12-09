# ADR-0006 — Agentes en Managed Agents: definiciones generadas, tokens en vault y ciclo de corridas

- **Estado**: aceptado — 2026-12-09
- **Contexto**: Etapa 2 (PROMPT_MAESTRO §7, §8, §23). Revalida ADR-0002 D8 y D9 contra la doc vigente (`cli/apply.md`, managed-agents: mcp, permission-policies, environments, vaults, scheduled-deployments, webhooks; Trigger.dev: triggering, idempotency, additionalFiles; verificadas 2026-12-08/09).

## Hallazgos en la documentación oficial

1. `ant apply` infiere el tipo de recurso por un `type:` top-level, por el directorio inmediato (`agents/`, `environments/`, `deployments/`, `vaults/`, `memory_stores/`) o por el prefijo del nombre. Los recursos se referencian entre sí **por ruta relativa** (`agent: ../agents/x.md`, `vault_ids: [../vaults/y.yaml]`). La página **no documenta** inclusión de archivos (`@file`) ni variables/plantillas: la URL de la Ops API (distinta en staging y producción) no se puede parametrizar dentro de los archivos.
2. Los `mcp_toolset` tienen por defecto `permission_policy: always_ask`: una sesión desatendida quedaría bloqueada en `requires_action` en la primera herramienta.
3. Con red `limited`, `allowed_hosts` también restringe `web_search`/`web_fetch` (corren en servidores de Anthropic). Un agente con web no puede compartir el entorno cerrado de los agentes sin web.
4. El snapshot de agente de una sesión trae `name` (no `metadata`); las sesiones creadas por un deployment traen `deployment_id`. Los webhooks traen sólo `type` + `id` (hay que releer el recurso).
5. `vaults.credentials` admite `static_bearer {token, mcp_server_url}`; el token se puede rotar con `update`; `mcp_server_url` es inmutable. Un vault sin `ant apply` de credenciales (ADR-0002 D9 se confirma).
6. Trigger.dev: `tasks.trigger(id, payload, {idempotencyKey})` desde un backend con `TRIGGER_SECRET_KEY` "Trigger only". `additionalFiles` copia archivos **relativos al proyecto** al build; con `legacyDevProcessCwdBehaviour: false` el cwd es el directorio del build en dev y deploy.

## Decisiones

| # | Decisión |
|---|---|
| A1 | **Definiciones generadas** (reemplaza D8): las fuentes son `packages/config/agents.yaml` + `models.yaml` (modelo, effort, web, presupuesto, horarios, herramientas) y `agents/` (prompts: `prompts/shared/policies.md` §8.4, `definitions/<agente>.md`, `deployments/<nombre>.md`). `pnpm --filter @autonoma/agents agents:render -- --env <env> --ops-url <url>` escribe el proyecto `ant apply` en `agents/build/<env>/{agents,environments,vaults,deployments}` (directorios que `ant apply` reconoce). Se commitea junto con su `claude-lock.json` cuando exista la URL de staging. Así el modelo sale sólo de `models.yaml` (regla de CLAUDE.md) y las herramientas habilitadas coinciden exactamente con los scopes del token. |
| A2 | **Scopes por agente** en `agents.yaml`: `ops_tools` (tabla §7.2/§8.3) + `submit_tool` propio (`*_submit_result`). El token del agente lleva `ops_tools + submit_tool`; la definición habilita esas mismas herramientas del `mcp_toolset` con `default_config.enabled: false` (defensa en capas: Anthropic no ofrece al modelo lo que no está habilitado y la Ops API responde 403 a lo que no está en el scope). |
| A3 | Permiso del toolset de la Ops API: `always_allow`. El control real está en la Ops API (scopes, gobernador, kill switch, idempotencia, auditoría); `always_ask` dejaría las sesiones colgadas. |
| A4 | **Dos entornos**: `cloud-default` con red `limited` sólo al host de la Ops API (sin package managers ni MCP extra); `cloud-web` (`unrestricted`) para agentes con web. El render **falla** si un agente con web tiene herramientas que gastan o publican (`media_generate`, `meta_*` de escritura, `offer_set`, `page_publish`, `refund_issue`) (§8.1). |
| A5 | **Nombres como identidad**: `autonoma-<env>-<agente>` (agentes), `autonoma-<env>-<kind>` (entornos), `autonoma-<env> ops token: <agente>` (vaults). El worker resuelve IDs por nombre con la API (sin lockfile en runtime) y reconoce sus sesiones (incluidas las de deployments) por `agent.name`; ignora las de otro entorno o sistema. |
| A6 | **Tokens** (concreta D9): `agents:provision` emite un token nuevo por agente, lo carga en el vault (`create` o `update` del `static_bearer` para `<OPS_API_URL>/mcp`) y recién entonces revoca los anteriores. El token en claro sólo vive en memoria y en el vault; en la DB queda el HMAC. Si el vault falla, el token nuevo se revoca. Con `AGENT_RUNTIME=sdk` el worker emite un **token efímero por corrida** y lo revoca al terminar. |
| A7 | **Ciclo de corridas** (`@autonoma/agents/runs`): `startManagedRun` crea la fila `agent_runs` antes de la sesión y le pasa `agent_run_id` en metadata. `finalizeSession` (webhook o reconcile; idempotente con `select … for update`) relee la sesión, adopta las de deployments, y marca `output_valid` sólo si la llamada al `submit_tool` propio tiene `idempotency_key` **y** figura `ok` en `audit_log` para ese agente; la salida guardada es la entrada validada por la Ops API, nunca el transcript. Sin submit válido: un único empujón (D5, `nudged_at`) y después `failed` + alerta. `budget_reached` y `requires_action` también alertan. |
| A8 | **Webhook** en ops-api `POST /internal/anthropic/webhook` (D6): firma verificada con el SDK (`ANTHROPIC_WEBHOOK_SIGNING_KEY`), encola `agent-session-finalize` en Trigger.dev con `idempotencyKey` por id de evento, registra la entrega una vez en `audit_log`, alerta `deployment_run.failed`. Si la cola falla responde 500 (Anthropic reintenta); nunca 3xx. Sin `TRIGGER_SECRET_KEY` deja la sesión al reconcile. |
| A9 | **Reconcile** cada 10 min (`agent-runs-reconcile`, `7-59/10`): re-finaliza corridas abiertas, adopta sesiones recientes (24 h) de nuestros agentes y falla las que nunca arrancaron (15 min). Si faltan variables, se saltea con aviso (no falla en loop). |
| A10 | El worker empaqueta config y prompts en `apps/worker/assets` (`scripts/sync-assets.mjs`, ignorado por git) vía `additionalFiles`, y los lee desde `process.cwd()/assets`. |
| A11 | `agent_runs` gana `nudged_at`, índice único parcial por `session_id`, checks de `runtime`/`status` (migración 0006). |

## Consecuencias

- Agregar un agente = entrada en `agents.yaml` + `agents/definitions/<agente>.md` + su `*_submit_result` en la Ops API (con su JSON Schema en `agents/schemas/`, verificado por test).
- Cambiar la URL de la Ops API exige re-render + `ant apply` + `agents:provision` (el `mcp_server_url` de la credencial es inmutable: se crea una nueva).
- Pendiente de staging (bloqueado por OWNER_TODO #4–#8, #11): primer `ant apply`, `agents:provision`, corrida manual y programada de `smoke`, prueba con `AGENT_RUNTIME=sdk`.

# Anthropic — Claude API, Managed Agents, Agent SDK, `ant` CLI

- **Estado**: ✅ VERIFICADO (parcial: lo listado abajo) — 2026-12-08
- **Fuentes**: referencia oficial empaquetada de Claude API (skill `claude-api`, caché 2026-11-03) y `https://code.claude.com/docs/en/agent-sdk/overview`, `.../agent-sdk/typescript.md` (leídas en vivo 2026-12-08).
- Lectura en vivo de `managed-agents/*` hecha el 2026-12-08 (ver sección final).
- **Usado en**: Etapas 2, 3–12 (todos los agentes), 11 (costos IA).

## Versiones y headers

| Ítem | Valor verificado |
|---|---|
| `anthropic-version` | `2026-10-21` (con esta versión, enviar `temperature`/`top_p`/`top_k` devuelve 400 en todos los modelos) |
| Beta Managed Agents | `managed-agents-2026-04-01` (agents, environments, sessions, vaults, credentials, deployments, deployment_runs). El SDK lo pone solo en `client.beta.*` |
| Beta Memory stores | **`agent-memory-2026-07-22`** — NO `managed-agents-2026-04-01`. Enviar ambos en una llamada a memory store = 400 |
| Toolset del agente | `agent_toolset_20260401` (8 herramientas: bash, read, write, edit, glob, grep, web_fetch, web_search) |
| SDK TS (API) | `@anthropic-ai/sdk` |
| Agent SDK TS | `@anthropic-ai/claude-agent-sdk` → `query({ prompt, options }): Query` (AsyncGenerator de `SDKMessage`) |
| CLI | `ant` ≥ 1.30 (≥ 1.34 para vaults); `ant apply` con `claude-lock.json` |

## Modelos y precios (USD / MTok, lista)

| Alias en `models.yaml` | ID | Input | Output | Cache read | Notas |
|---|---|---|---|---|---|
| strategic | `claude-opus-5-5` | 4.00 | 20.00 | 0.20 | Thinking **no se puede desactivar**; `effort` default **`medium`** (fijarlo explícito); `tool_choice` forzado (`any`/`tool`) → 400 |
| writer | `claude-sonnet-5-5` | 2.00 | 10.00 | 0.10 | `tool_choice` forzado → 400; effort default `high` |
| checker | `claude-haiku-5-5` | 0.10 | 0.50 | (no verificado) | Precio para prompts ≤ 100K tokens; > 100K: 0.50 / 2.50 |

- Web search: **USD 10 / 1.000** búsquedas. Sesión Managed Agents en `running`: **USD 0,08 / hora**. ✅ coincide con el documento.
- Los IDs se usan tal cual (sin sufijo de fecha).

## Managed Agents — hechos relevantes para el diseño

1. **Flujo**: Agent (una vez, versionado) → Session (cada corrida). `model/system/tools/mcp_servers/skills` viven en el agente. Las sesiones fijan versión.
2. **Presupuesto por sesión**: `budget: { type: "limit", max_list_cost: { amount: "<centavos>", currency: "USD" } }` — sólo USD, string en unidades menores. Al llegar: sesión `idle` con `stop_reason: budget_reached` (no termina; cambiar/quitar el budget la reanuda). Cuenta tokens a precio de lista + búsquedas + horas de sesión.
3. **Scheduled deployments**: `POST /v1/deployments` con `agent`, `environment_id`, `initial_events` (≥1 `user.message` o `user.define_outcome`), `schedule: { type: "cron", expression, timezone }` (IANA). Acepta `budget` (se copia a cada sesión). **Jitter de ejecución hasta 15% del intervalo, máx. 9 min.** Máx. 1.000 deployments/organización. Corrida manual: `POST /v1/deployments/{id}/run` (funciona aun pausado; no emite webhooks `deployment_run.*`). Rate limit → corrida fallida sin reintento.
4. **Sin cliente conectado en corridas programadas**: toda herramienta con política `always_ask` (que es el **default de los `mcp_toolset`**) o `auto` indeterminada deja la sesión esperando indefinidamente. → ver ADR-0002 D3.
5. **Vaults**: credenciales `static_bearer` / `mcp_oauth` indexadas por `mcp_server_url` (normalizado: esquema/host en minúscula, sin puerto default ni barra final; otro path/subdominio/puerto ≠ match). `environment_variable` con `networking.allowed_hosts` y `injection_location`. Se adjuntan con `vault_ids` al crear la sesión/deployment. `ant apply` crea el vault pero **no** gestiona credenciales (se cargan con `ant beta:vaults:credentials create` o SDK).
6. **Memory stores**: montados en `/mnt/memory/<store>/`, `access: "read_only" | "read_write"` (enforced a nivel filesystem en cloud). **Máx. 8 por sesión.** Sin webhooks por memoria individual.
7. **Webhooks (Anthropic → nosotros)**: alta **sólo desde la Console** (Manage → Webhooks), secreto `whsec_` mostrado una vez. Headers `webhook-id`, `webhook-timestamp`, `webhook-signature`; verificar con `client.beta.webhooks.unwrap(rawBody, { headers })`, que lee **`ANTHROPIC_WEBHOOK_SIGNING_KEY`**. Payload fino (tipo + id) → hay que leer el recurso. Hasta 3 intentos y luego **se descarta**; sin orden garantizado; dedupe por `id`. Tipos útiles: `session.status_idled`, `session.status_terminated`, `deployment_run.succeeded|failed`, `deployment.paused`.
8. **Web tools**: `{type: "agent_toolset_20260401"}` sin `configs` habilita las 8 herramientas incluidas web. Deshabilitar web explícitamente salvo en researcher/writer/fact-checker; usar `allowed_domains` **o** `blocked_domains` (nunca ambos). Con networking `limited`, `allowed_hosts` del environment también limita a web_search/web_fetch.
9. **Archivar es irreversible** en todos los recursos (agent, environment, session, vault, credential, deployment).
10. **Disponibilidad**: Managed Agents sólo en Claude API (no Bedrock/Vertex/Foundry). No elegible para ZDR; el historial de sesión se guarda hasta borrarlo → no poner datos personales de compradores en sesiones de agentes.
11. **`ant apply`**: en shell sin terminal imprime el plan y sale; aplica sólo con `--yes`. CI recomendado: `ant apply --dry-run <dirs>` en PR, `ant apply --yes <dirs>` en push a `main`, commitear `claude-lock.json`. Reconoce como recurso: archivos con `type:` top-level, archivos directamente en `agents/`, `environments/`, `memory_stores/`, `vaults/`, `deployments/`, o con nombre que empieza por `agent|environment|memory_store|deployment`. Referencias entre recursos por path relativo. Un recurso creado fuera de `ant apply` no se puede adoptar.

## Agent SDK (plan B, `AGENT_RUNTIME=sdk`)

- Paquete `@anthropic-ai/claude-agent-sdk`; `query()`; opciones `mcpServers: Record<string, McpServerConfig>`, `allowedTools`, `disallowedTools`, `permissionMode`, **`maxBudgetUsd`** (estimación del lado cliente, puede pasarse: dejar margen).
- Requiere autenticación por **API key** (Anthropic no permite login de claude.ai en productos de terceros).
- ✅ Resuelto el 2026-12-08 (ver sección final).

## Permisos / límites a pedir al Dueño

- API key de un workspace de **staging** y otro de **producción** (Console). Créditos cargados. Límites de gasto del workspace configurados en Console como tope de última instancia.
- Alta del endpoint de webhooks en Console (por workspace) y copia del secreto `whsec_`.

## Verificado 2026-12-08 — inicio de Etapa 2 (docs `managed-agents/*.md` + tipos de `@anthropic-ai/sdk` 1.18.0 y `@anthropic-ai/claude-agent-sdk` 0.3.337)

- **MCP en Managed Agents**: servidor remoto con transporte **Streamable HTTP** (SSE sólo como fallback); `mcp_servers: [{type: "url", name, url}]` en el agente; credencial por vault con `mcp_server_url` normalizado. Si el servidor no responde o rechaza la credencial, la sesión arranca igual y emite `session.error` con `mcp_connection_failed_error` / `mcp_authentication_failed_error`.
- **Sesión**: `client.beta.sessions.create({ agent, environment_id, vault_ids, budget, initial_events: [{type: "user.message", content: [{type: "text", text}]}] })`. `budget = {type: "limit", max_list_cost: {amount: "<centavos USD>", currency: "USD"}}`; sólo al crear; puede pasarse un poco (se controla entre requests).
- **Costo real por sesión**: `session.usage` = `{input_tokens, output_tokens, cache_read_input_tokens, cache_creation{ephemeral_5m_input_tokens, ephemeral_1h_input_tokens}, list_cost{amount: "<centavos>", currency}, active_seconds, server_tool_use{web_search_requests, web_fetch_requests}}`. Se lee al quedar `idle`; también llega un evento `session.usage` justo antes de cada idle. → `agent_runs.cost_usd_micros = list_cost.amount × 10.000`.
- **Eventos de herramientas MCP**: `agent.mcp_tool_use {id, name, input, mcp_server_name, evaluated_permission}` y `agent.mcp_tool_result {mcp_tool_use_id, content, is_error}`. Listado con `client.beta.sessions.events.list(sessionId)`.
- **Webhooks**: `client.beta.webhooks.unwrap(body, {headers, key?})` → `{id, created_at, type: "event", data: {type, id, organization_id, workspace_id}}`. Tipos relevantes confirmados: `session.status_idled`, `session.status_terminated`, `session.budget_reached`, `session.requires_action`, `deployment_run.succeeded|failed`, `deployment.paused`, `vault_credential.refresh_failed`.
- **Agent SDK (plan B)** — resuelve los pendientes: `McpHttpServerConfig = {type: "http", url, headers?, tools?, timeout?}`; resultado final `SDKResultMessage` con `total_cost_usd`, `num_turns`, `duration_ms`, `is_error`, `stop_reason` y `modelUsage` por modelo (`inputTokens`, `outputTokens`, `cacheReadInputTokens`, `cacheCreationInputTokens`); opciones `maxBudgetUsd` (corta con `error_max_budget_usd`), `effort`, `allowedTools`, `permissionMode`, `maxTurns`.

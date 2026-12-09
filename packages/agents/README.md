# @autonoma/agents

Operación de los agentes de producción (Etapa 2, ADR-0006):

- `render`: genera el proyecto `ant apply` de un entorno (`agents/build/<env>/`) desde `packages/config/agents.yaml` + `models.yaml` y los prompts de `agents/`.
- `provision`: emite un token de Ops API por agente (sólo se guarda el hash) y lo carga como credencial `static_bearer` en el vault del agente. Nunca imprime el token.
- `runs`: lanza sesiones, las cierra (`finalizeSession`) validando el `*_submit_result` contra `audit_log`, y registra tokens y costo en `agent_runs`.

```bash
pnpm --filter @autonoma/agents agents:render -- --env staging --ops-url https://ops.staging.example
pnpm --filter @autonoma/agents agents:provision -- --env staging --ops-url https://ops.staging.example
pnpm --filter @autonoma/agents agents:run -- --env staging --agent smoke
```

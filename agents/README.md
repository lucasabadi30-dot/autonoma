# Agentes de producción (Claude Managed Agents)

- `definitions/<agente>.md` (system prompt) y `deployments/<nombre>.md` (mensaje inicial): **fuentes**. El proyecto `ant apply` se genera en `build/<env>/` con `agents:render` (ADR-0006, reemplaza ADR-0002 D8).
- `prompts/shared/policies.md`: contrato §8.4, antepuesto a todos los system prompts por el render.
- `schemas/`: JSON Schemas de la salida de cada agente (`strict: true`; sin `tool_choice` forzado, ADR-0002 D5).
- Modelos, horarios y presupuestos: `packages/config/agents.yaml` y `models.yaml`.

Placeholders en prompts: `{{agent}}`, `{{submit_tool}}`, `{{env}}`.

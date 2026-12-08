# Agentes de producción (Claude Managed Agents)

- `definitions/*.md`, `environments/*.md`, `deployments/*.md`: recursos para `ant apply`. Cada archivo lleva `type:` en el frontmatter y CI aplica nombrando directorios explícitos (ADR-0002 D8).
- `prompts/shared/`: bloques comunes (contratos de comportamiento §8.4), inlinados con `@file`.
- `schemas/`: JSON Schemas de la salida de cada agente (`strict: true`; sin `tool_choice` forzado, ADR-0002 D5).
- Modelos, horarios y presupuestos: `packages/config/agents.yaml` y `models.yaml`.

Se puebla desde la Etapa 2 (`ceo` mínimo y `smoke`).

# ADR-0001 — Arquitectura base de AUTÓNOMA

- **Fecha**: 2026-12-08 · **Estado**: Aceptada (sujeta a verificación de integraciones pendientes, ver `docs/STATUS.md`)

## Contexto

Hay que operar una empresa de productos digitales (e-books + complementos) en Argentina con mínima intervención humana, cobrando en ARS con Mercado Pago y comprando medios en Meta, sin que el dinero dependa de un LLM (PROMPT_MAESTRO §1–3).

## Decisión

1. **"El LLM decide, el código ejecuta y controla."** Los agentes sólo hablan con la **Ops API** (servidor MCP propio, Streamable HTTP, token por agente con scopes). La Ops API valida (zod), aplica el **Gobernador** (librería pura), ejecuta con idempotencia, verifica leyendo la API real y audita.
2. **Runtime de agentes: Claude Managed Agents** (beta `managed-agents-2026-04-01`) con scheduled deployments, vaults, memory stores y presupuesto por sesión. **Plan B**: interfaz `AgentRunner` con implementación sobre `@anthropic-ai/claude-agent-sdk` corriendo en Trigger.dev, conmutada por `AGENT_RUNTIME=managed|sdk`.
3. **Orquestación determinística: Trigger.dev v4** (cron, colas, reintentos, pipelines, render). Alternativa: Inngest.
4. **Estado: Supabase** (Postgres + pgvector + Storage privado + Auth). Dinero en `bigint` centavos + `currency`. IDs uuid v7. Fechas `timestamptz` UTC.
5. **Tienda propia** Next.js multimarca por host en Vercel + **Mercado Pago Checkout Pro**. Shopify queda como adaptador alternativo (`StorefrontProvider`).
6. **ops-api** en contenedor (Railway por defecto; Fly.io alternativa) con Node 22 + Hono + `@modelcontextprotocol/sdk`.
7. **Monorepo** pnpm + Turborepo, TypeScript `strict`, Drizzle, Vitest, Playwright, pino, Sentry.
8. **Proveedores intercambiables** detrás de interfaces; **registro de modelos** en `packages/config/*.yaml` con `deprecated_at`.
9. **Separación de privilegios**: quien lee internet no gasta; quien gasta no navega.

## Consecuencias

- Más piezas que un SaaS armado, pero cada flujo de dinero es testeable y auditable.
- Dependencia de una beta (Managed Agents) mitigada por el plan B obligatorio.
- Los ajustes surgidos de la verificación de Anthropic están en **ADR-0002**.

## Alternativas descartadas

- Shopify como tienda principal: comisión extra con pasarela externa, una tienda por marca, menos control de entrega (a re-verificar en vivo; ver `docs/integrations/` cuando se habilite la red).
- Cloud scheduled tasks de Claude Code para producción: research preview, consumen la cuenta personal, mínimo 1 h, pueden quedar esperando aprobación.

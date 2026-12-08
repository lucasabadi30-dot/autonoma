# Sentry, uptime monitor, Telegram bot

- **Estado**: 🟡 PARCIAL — Sentry verificado; uptime y Telegram pendientes.
- **Doc oficial**: https://docs.sentry.io
- **Se necesita a partir de la Etapa**: 1
- **Regla**: nada de esta ficha se usa para codear hasta que tenga versión, endpoints, permisos, límites y fecha de verificación completos (regla 0.2.2).

## Supuestos del PROMPT_MAESTRO a confirmar

- [ ] Planes, SDK Next.js/Node, API de Telegram Bot para alertas.

## Resultado de la verificación

| Campo | Valor |
|---|---|
| Versión de API usada | _pendiente_ |
| Endpoints | _pendiente_ |
| Permisos / scopes | _pendiente_ |
| Límites (rate, cuotas, tamaño) | _pendiente_ |
| Precio | _pendiente_ |
| Fecha de verificación | _pendiente_ |
| Discrepancias con el PROMPT_MAESTRO | _pendiente_ |

## Verificado 2026-12-08

- Sentry Next.js: paquete **`@sentry/nextjs`**, instalación con `npx @sentry/wizard@latest -i nextjs` (crea config client/server/edge, `instrumentation`, `withSentryConfig`).

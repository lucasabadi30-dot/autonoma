# Mercado Pago (Checkout Pro, Webhooks, Pagos, Reembolsos, Contracargos)

- **Estado**: 🟡 PARCIAL — webhooks, Orders API y reembolso verificados; comisiones AR pendientes (página de costos exige login).
- **Doc oficial**: https://www.mercadopago.com.ar/developers/es/docs/checkout-pro
- **Se necesita a partir de la Etapa**: 7
- **Regla**: nada de esta ficha se usa para codear hasta que tenga versión, endpoints, permisos, límites y fecha de verificación completos (regla 0.2.2).

## Supuestos del PROMPT_MAESTRO a confirmar

- [ ] Preferencias `POST /checkout/preferences` con `items`, `payer.email`, `external_reference`, `notification_url`, `back_urls`, `auto_return`, `statement_descriptor` (largo máx.), `metadata`, `binary_mode`, `payment_methods.installments`; header `X-Idempotency-Key`.
- [ ] Firma de webhook `x-signature: ts=…,v1=…` = HMAC-SHA256 sobre `id:<data.id>;request-id:<x-request-id>;ts:<ts>;` (verificar regla de minúsculas en `data.id` alfanumérico y si el SDK Node trae helper).
- [ ] Tópicos de notificación vigentes para pagos, contracargos y reclamos (nombres exactos).
- [ ] `GET /v1/payments/{id}`: campos `status`, `status_detail`, `fee_details`, `net_received_amount`, `money_release_date`.
- [ ] Reembolsos `POST /v1/payments/{id}/refunds` (total/parcial) con idempotencia.
- [ ] Búsqueda por `external_reference` para conciliación (`/v1/payments/search`).
- [ ] Usuarios y tarjetas de prueba; diferencias entre credenciales de prueba y producción en 2026.
- [ ] Comisiones y plazos de liberación vigentes en AR (el ejemplo del documento usa 7,85%).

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

## Verificado 2026-12-08 (fuente: `.../developers/es/docs/your-integrations/notifications/webhooks`)

- **Firma**: header `x-signature: ts=<epoch>,v1=<hex HMAC>`; también `x-request-id`. El secreto se genera al guardar la configuración de Webhooks en "Tus integraciones" (no vence; se puede restablecer).
- **El SDK oficial Node `mercadopago` trae validador**: `import { WebhookSignatureValidator, InvalidWebhookSignatureError } from 'mercadopago'` → `WebhookSignatureValidator.validate({ xSignature, xRequestId, dataId: req.query['data.id'], secret })`; inválida → responder 401. **Decisión**: usar el helper del SDK (no HMAC a mano). → ADR-0003 M1.
- **Respuesta**: HTTP 200 o 201 dentro de **22 s**; si no, reintento **cada 15 min**; después del 3er intento se espacia pero sigue enviando.
- **Tópicos relevantes para Checkout Pro**: `payment` (GET `/v1/payments/[ID]`), `topic_chargebacks_wh` (contracargos y cambios de liberación de dinero; GET `/v1/chargebacks/[ID]`), `topic_claims_integration_wh` (reclamos; GET `/post-purchase/v1/claims/[claim_id]`), `topic_merchant_order_wh`, `stop_delivery_op_wh` (alertas de fraude post-pago → **no entregar**; agregar al diseño), `topic_card_id_wh`.
- Payload ejemplo: `{ id, live_mode, type: "payment", action: "payment.created", api_version: "v1", data: { id } }`.

## Verificado 2026-12-08 — Checkout Pro: dos modalidades (render Playwright de `/docs/checkout-pro-orders/*` y `/docs/checkout-pro-preferences/*`)

- **Checkout Pro vía Orders API** (nueva, recurso unificado): `POST https://api.mercadopago.com/v1/orders` con header **`X-Idempotency-Key`** (UUID por intento). Campos: `type: "online"` (único valor), `processing_mode: "manual"` (único valor), `total_amount` (string, = Σ unit_price×quantity), `external_reference`, `expiration_time` (ISO 8601, p. ej. `P1D`), `items[]` (`title`, `quantity`, `unit_price`). Respuesta: `id`, `status: "created"`, **`checkout_url`** (redirect), `client_token`. Gestión posterior por id: consulta `GET /v1/orders/{order_id}`, cancelación, reembolso. Configuraciones: binary mode, exclusión de medios, vigencia, descripción en resumen de tarjeta, redirect externo. Webhook: evento **"Order (Mercado Pago)"**, tópico `order`.
- **Checkout Pro vía Preferences API**: sigue documentado (la forma que asume el PROMPT_MAESTRO).
- En el menú de MP, "Integración vía **Payments API (legacy)**" y una guía "Cómo migrar de la Payments API a la Orders API" → la dirección de MP es Orders API. Decisión en ADR-0003 M5.
- Reembolsos (Payments): referencia en `/reference/online-payments/checkout-api-payments/create-refund/post`.
- Pagos de prueba con tarjeta: guía `/docs/checkout-pro-orders/integration-test/test-purchase-with-card`.
- MP publica un **MCP Server** oficial y un **MP CLI** (útiles para desarrollo; no para producción, regla 2.1).

# Mercado Pago (Checkout Pro, Webhooks, Pagos, Reembolsos, Contracargos)

- **Estado**: ❌ PENDIENTE DE VERIFICACIÓN — no se pudo leer la documentación oficial el 2026-12-08: la red de la sesión bloquea `www.mercadopago.com.ar, api.mercadopago.com`.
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

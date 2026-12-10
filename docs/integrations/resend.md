# Resend (email transaccional + webhooks)

- **Estado**: ✅ VERIFICADO (webhooks y planes) — 2026-12-08
- **Doc oficial**: https://resend.com/docs
- **Se necesita a partir de la Etapa**: 7
- **Regla**: nada de esta ficha se usa para codear hasta que tenga versión, endpoints, permisos, límites y fecha de verificación completos (regla 0.2.2).

## Supuestos del PROMPT_MAESTRO a confirmar

- [ ] Límites del plan, verificación de dominio (SPF/DKIM/DMARC), firma de webhooks (Svix?) y eventos `delivered|bounced|complained|opened`.
- [ ] React Email como plantillas.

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

- Webhooks firmados con **Svix**: headers `svix-id`, `svix-timestamp`, `svix-signature`; el SDK verifica con el signing secret (también devuelto por la API de webhooks). → `RESEND_WEBHOOK_SECRET` OK.
- Planes: Free, Pro, Scale, Enterprise. Add-on de dominios: USD 20/mes por +100 dominios (Pro/Scale) → con 1 dominio de envío por marca alcanza el plan base al principio.

## Verificado 2026-12-10 — envío

- `POST https://api.resend.com/emails`, `Authorization: Bearer re_…`; **`User-Agent` obligatorio** (sin él: 403, código 1010).
- Cuerpo: `from`, `to` (≤ 50), `subject`, `html`/`text`, `reply_to`, `cc`, `bcc`, `tags`, `attachments` (≤ 40 MB).
- Header `Idempotency-Key`: ≤ 256 caracteres, dura 24 h.
- Respuesta: `{ "id": "…" }`. Límite: 10 req/s por equipo (429 al pasarse).
- Implementación: `packages/integrations/email` (`resendMailer`), remitente `hola@mail.<HOUSE_DOMAIN>`.

# Higgsfield API

- **Estado**: 🟡 PARCIAL — auth y modelo de integración verificados; precios pendientes.
- **Doc oficial**: https://docs.higgsfield.ai
- **Se necesita a partir de la Etapa**: 8
- **Regla**: nada de esta ficha se usa para codear hasta que tenga versión, endpoints, permisos, límites y fecha de verificación completos (regla 0.2.2).

## Supuestos del PROMPT_MAESTRO a confirmar

- [ ] Auth con key id/secret, modelos, precios, webhooks/polling.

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

## Verificado 2026-12-08 (docs.higgsfield.ai)

- Auth: header **`Authorization: Key ${HF_API_KEY_ID}:${HF_API_KEY_SECRET}`** ✅ coincide con `HIGGSFIELD_KEY_ID/SECRET`.
- Flujo: enviar request a un endpoint de modelo → **polling** o **webhook** al terminar.

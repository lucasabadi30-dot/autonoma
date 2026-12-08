# Google Gemini API (Veo 3.1, Imagen / Gemini image)

- **Estado**: ❌ PENDIENTE — la página de precios (`aistudio.google.com/docs/pricing`) carga vacía aun con navegador headless; reintentar en Etapa 8.
- **Doc oficial**: https://ai.google.dev/gemini-api/docs
- **Se necesita a partir de la Etapa**: 8
- **Regla**: nada de esta ficha se usa para codear hasta que tenga versión, endpoints, permisos, límites y fecha de verificación completos (regla 0.2.2).

## Supuestos del PROMPT_MAESTRO a confirmar

- [ ] IDs vigentes `veo-3.1`, `veo-3.1-fast`, `veo-3.1-lite` y precios por segundo (doc: 0,40 / 0,10 / 0,05 USD).
- [ ] ID vigente de generación de imagen.
- [ ] Acceso a Google Trends API alpha (solicitud).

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

## Nota 2026-12-08
- La doc se mudó: ai.google.dev/gemini-api/docs/pricing → `aistudio.google.com/docs/pricing`; platform.openai.com/docs/models → `developers.openai.com/api/docs/models`. Hay que permitir esos hosts en el environment `autonoma`.

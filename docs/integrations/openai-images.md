# OpenAI Images API

- **Estado**: ✅ VERIFICADO — 2026-12-08
- **Doc oficial**: https://platform.openai.com/docs/guides/image-generation
- **Se necesita a partir de la Etapa**: 8
- **Regla**: nada de esta ficha se usa para codear hasta que tenga versión, endpoints, permisos, límites y fecha de verificación completos (regla 0.2.2).

## Supuestos del PROMPT_MAESTRO a confirmar

- [ ] ID vigente del modelo de imagen (el documento indica que `gpt-image-1` se retiró en 2026) y precio por imagen.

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

## Verificado 2026-12-08 (developers.openai.com)

- Modelos de imagen vigentes: **`gpt-image-2.5-sunburst`** (edición precisa), **`gpt-image-2.5-flare`** (rápido), y en precios **`gpt-image-2.6-sunburst` / `gpt-image-2.6-flare`** (USD 8 input / 30 output / 2 cached por MTok de imagen).
- Se usan desde la Images API o la Responses API. → `media-models.yaml`: `image.text_heavy` = `gpt-image-2.6-flare` (fallback 2.5); recordar que el texto final se compone en HTML (§10.8).

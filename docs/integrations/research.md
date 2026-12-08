# Investigación — Google Trends, SerpApi, Mercado Libre, Reddit, TikTok

- **Estado**: 🟡 PARCIAL — Trends y Mercado Libre verificados; SerpApi pendiente (host no habilitado).
- **Doc oficial**: https://developers.mercadolibre.com.ar
- **Se necesita a partir de la Etapa**: 3
- **Regla**: nada de esta ficha se usa para codear hasta que tenga versión, endpoints, permisos, límites y fecha de verificación completos (regla 0.2.2).

## Supuestos del PROMPT_MAESTRO a confirmar

- [ ] Google Trends API alpha: acceso y cuotas.
- [ ] SerpApi: precio y términos.
- [ ] Mercado Libre: endpoints de búsqueda/categorías y auth vigente (app registrada).
- [ ] Términos de Reddit/TikTok para uso comercial (sólo vía web_search en v1).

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

- **Google Trends API**: sigue en **alfa con solicitud de acceso** ("Apply for the alpha"), 5 años de datos. ✅ → tarea humana #17.
- **Mercado Libre**: búsquedas `/sites/MLA/search` (p. ej. por `nickname`/`sellerid`), categorías y atributos documentados. Aviso de deprecación: `/items?ids=` y `/users?ids=` → usar **`/items/bulk?ids=`** y **`/users/bulk?ids=`** (migrar antes del 25/10/2026; ya pasó → usar sólo bulk).

# Investigación — Google Trends, SerpApi, Mercado Libre, Reddit, TikTok

- **Estado**: 🟡 PARCIAL — Mercado Libre (endpoints públicos) ✅ verificado empíricamente 2026-12-09; Google Trends sin acceso (alfa); SerpApi pendiente (sin contratar).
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

## Verificado 2026-12-09 (prueba empírica desde GitHub Actions, workflow `integration-probes`)

La documentación de developers.mercadolibre.com.ar responde 403 al lector de la sesión; se verificó la API directamente, sin autenticación:

| Endpoint | Resultado sin app/token |
|---|---|
| `GET /sites/MLA` | 200 (datos del sitio, moneda ARS) |
| `GET /sites/MLA/search?q=…` | **403 forbidden** → requiere app registrada y token |
| `GET /trends/MLA` | **403** `PA_UNAUTHORIZED_RESULT_FROM_POLICIES` → requiere app |
| `GET /sites/MLA/domain_discovery/search?q=…&limit=N` | 200 (categoría y dominio que predice para la búsqueda) |
| `GET /categories/{id}` | 200 (`name`, `path_from_root`, `permalink`, `total_items_in_this_category`) |

- **Implementado** (`@autonoma/integration-research` `mlCategoriesFor`, herramienta `research_marketplace_ar`): búsqueda → categorías → cantidad de publicaciones (proxy de oferta/saturación local). No da precios ni ventas.
- **Pendiente** (OWNER_TODO 26, app de Mercado Libre): búsqueda con precios y tendencias. Hasta entonces, precios AR vía `web_search` con fuente citada.
- **Google Trends**: sin acceso a la alfa ⇒ `research_get_trends` responde `available: false` con el motivo y levanta una alerta `info` por día (§23 Etapa 3: "deshabilitado con alerta").
- **Meta Ad Library**: la API no sirve para anuncios comerciales de EE.UU./AR (§10.6) ⇒ `research_ad_intel` sólo devuelve observaciones cargadas por personas (`manual_snapshot`, corridas `ad_scan` de `human:*`).

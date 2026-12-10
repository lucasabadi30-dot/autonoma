# Meta — Marketing API, Conversions API, Pages, Instagram, Ad Library

- **Estado**: ✅ VERIFICADO para Etapa 9 (campañas, conjuntos, imágenes, creatividades, anuncios, estados, insights, rate limits) — 2026-12-10. Quedan sin documentar en Meta: código de error de verificación de identidad del anunciante (se clasifica por texto).
- **Doc oficial**: https://developers.facebook.com/docs/marketing-api
- **Se necesita a partir de la Etapa**: 9
- **Regla**: nada de esta ficha se usa para codear hasta que tenga versión, endpoints, permisos, límites y fecha de verificación completos (regla 0.2.2).

## Supuestos del PROMPT_MAESTRO a confirmar

- [ ] Versión estable vigente (el documento dice v26.0 al 12/2026) y fecha de expiración de la versión elegida.
- [ ] Niveles de acceso: default con `ads_management`/`ads_read` para cuentas propias; requisitos del tier superior y App Review.
- [ ] Permisos del system user (lista del documento §10.5.3).
- [ ] `OUTCOME_SALES`, CBO, `LOWEST_COST_WITHOUT_CAP`, `OFFSITE_CONVERSIONS`, `promoted_object`, `targeting_automation.advantage_audience`.
- [ ] Advantage+ sales: `advantage_state_info.advantage_state = ADVANTAGE_PLUS_SALES`; endpoints legacy de ASC deprecados desde v25.
- [ ] Campo de identidad de Instagram en `object_story_spec` (nombre vigente).
- [ ] Presupuestos en unidades menores de la moneda de la cuenta (offset para ARS).
- [ ] Headers de rate limit `X-Business-Use-Case-Usage` / `X-Ad-Account-Usage` y códigos de throttling.
- [ ] CAPI: campos `event_id`, `user_data` (`em`, `client_ip_address`, `client_user_agent`, `fbp`, `fbc`), `action_source`, `test_event_code`.
- [ ] Ad Library API: sólo anuncios políticos/sociales y entregados en UE/RU (confirmar que sigue así).
- [ ] La API no permite crear Páginas de Facebook (confirmar).
- [ ] Política de Special Ad Category 'Financial products and services' y restricción a inversiones.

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

## Verificado 2026-12-08 (fuente: `developers.facebook.com/docs/graph-api/changelog/versions`)

- Versiones publicadas listadas: v20.0 … **v27.0**. El documento asume v26.0 → usar **v27.0** si es estable, tras leer su fecha de expiración (pendiente: la tabla de fechas se carga por JS). → ADR-0003 M2.

## Corrección 2026-12-08

- ⚠️ La nota anterior ("existe v27.0") era **incorrecta**: salió de texto suelto del HTML. La tabla oficial renderizada (es y en) dice:

| Versión | Lanzamiento | Caducidad |
|---|---|---|
| **v26.0** (última) | 29/07/2026 | por determinar |
| v25.0 | 18/02/2026 | 29/07/2028 |
| v24.0 | 08/10/2025 | 18/02/2028 |
| v23.0 | 29/05/2025 | 08/10/2027 |

→ `META_API_VERSION=v26.0`. ✅ coincide con el PROMPT_MAESTRO.

## Verificado 2026-12-08

- **Acceso**: "Si tu app solo administra tu cuenta publicitaria, el **acceso estándar** a `ads_read` y `ads_management` es suficiente"; acceso avanzado sólo para cuentas de terceros. ✅ coincide. (La doc de Marketing API se mudó a `developers.facebook.com/documentation/ads-commerce/...`.)
- **CAPI**: parámetros `event_time`, `event_id`, `action_source`, `event_source_url`, `user_data`, `test_event_code`. `client_ip_address`, `client_user_agent`, `fbc`, `fbp` **sin hash**; email (`em`) con hash. ✅
- **Ad Library API**: devuelve anuncios sobre temas sociales/elecciones/política de cualquier país (7 años) y **anuncios de cualquier tipo entregados en UK/UE (último año)**. ✅ coincide: no sirve para anuncios comerciales sólo-EE.UU. o sólo-AR.

## Estado de la cuenta (Dueño, 2026-12-10)

- **Negocio** (porfolio dumo.ar 2184188339148954): sin verificar, no aplica (persona física monotributista). No bloquea anuncios.
- **Cuenta publicitaria** act_1086802057735807 «Dumo shop»: verificación de identidad (DNI) en curso. El nombre verificado se ve en la Biblioteca de anuncios.
  - Hasta que se apruebe, crear anuncios puede fallar con error de verificación. Ese error **no se reintenta en loop**: se registra, se avisa al Dueño y se espera.
- **Facturación**:
  - pagos automáticos con 2 MasterCard; umbral USD 12;
  - límite diario de Meta USD 223,97;
  - **sin límite de gasto de cuenta** (el tope de USD 20/día lo pone el código como presupuesto de campaña);
  - cobros fallidos el 6/12 y el 8/12 (uno se reintentó y quedó pagado).
- **Campañas existentes**: «CBO testeo cepillo 9 en 1» (completada, ajena a AUTÓNOMA): no se toca. **Orden del Dueño 2026-12-10**: «quiero que vos hagas, publiques y vendas» → AUTÓNOMA lanza sola sus campañas de test (nombre `AUT | …`), siempre dentro del gobernador (USD 20/día).
- **Píxel**: 1189512626834780 «pixel shopify», con acceso parcial del system user (sin audiencias). No usar 2250617198860373.
- dumora.store es pública (sin contraseña).

## Verificado 2026-12-10 — Etapa 9 (developers.facebook.com/documentation/ads-commerce/marketing-api/…)

- Versiones: v27.0 (04/11/2026) es la última; **v26.0 sin fecha de caducidad** → seguimos en v26.0.
- `POST /act_{id}/campaigns`:
  - único obligatorio: `special_ad_categories` (Meta usa `[]` en su ejemplo);
  - `objective=OUTCOME_SALES`, `status` sólo ACTIVE|PAUSED al crear, `buying_type` AUCTION;
  - presupuesto en campaña **o** en conjunto, no ambos; `bid_strategy=LOWEST_COST_WITHOUT_CAP` explícito (el default es ambiguo);
  - `is_adset_budget_sharing_enabled` no hace falta con presupuesto de campaña.
- Advantage+ legacy (`smart_promotion_type=AUTOMATED_SHOPPING_ADS`) no se puede crear desde v25. `advantage_state_info` es de sólo lectura: se activa con presupuesto de campaña + Advantage+ audience + sin restricción de ubicaciones.
- Presupuestos en la unidad mínima de la moneda: el ejemplo oficial `daily_budget=100000` = USD 1000. La cuenta USD tiene offset 100 y mínimo diario 100 (USD 1), leído con la herramienta de Meta Ads.
- `POST /act_{id}/adsets`:
  - `optimization_goal=OFFSITE_CONVERSIONS`, `billing_event=IMPRESSIONS`, `destination_type=WEBSITE`;
  - `promoted_object {pixel_id, custom_event_type: PURCHASE}`;
  - `targeting.geo_locations.countries` obligatorio;
  - `targeting_automation.advantage_audience=1` (con él, `age_min` entre 18 y 25 y sin `age_max`);
  - `bid_amount` no hace falta con LOWEST_COST_WITHOUT_CAP.
- `POST /act_{id}/adimages` con `bytes` en base64 → `images.{name}.hash`.
- `POST /act_{id}/adcreatives`:
  - `object_story_spec.page_id` + `link_data {link, message, name, description, image_hash, call_to_action {type: SHOP_NOW, value {link}}}`;
  - Instagram: `instagram_user_id` (`instagram_actor_id` deprecado en v22);
  - mejoras de creatividad opcionales (`degrees_of_freedom_spec`), no se envían.
- `POST /act_{id}/ads`: `name`, `adset_id`, `creative {creative_id}`, `status`.
- Estados: `POST /{id} status`. `effective_status` incluye CAMPAIGN_PAUSED, PENDING_REVIEW, DISAPPROVED y WITH_ISSUES.
- Insights: `level=ad`, `time_increment=1`, `time_range {since, until}` en fechas.
  - Compras: `actions` / `action_values` con `offsite_conversion.fb_pixel_purchase`, o en su defecto `omni_purchase`.
  - `spend` viene en unidades de la moneda.
- Rate limits:
  - headers `X-Business-Use-Case-Usage`, `X-Ad-Account-Usage` y `X-FB-Ads-Insights-Throttle`;
  - códigos 4, 17 (2446079), 613 (1487742, 5044001, 1487632) y 80000–80014. El tope de acceso estándar es 9000 de puntaje.
- `account_status`: 1 ACTIVE, 2 DISABLED, 3 UNSETTLED, 7 PENDING_RISK_REVIEW, 8 PENDING_SETTLEMENT, 9 IN_GRACE_PERIOD, 100/101 cierre.
- Implementación: `packages/integrations/meta` (MarketingApi; el token va en `Authorization: Bearer`, nunca en la URL, con `appsecret_proof`) y `packages/ads` (ADR-0014).

## Video (reels) — leído 2026-12-10

- `POST /act_{id}/advideos` con `file_url`; devuelve `id`/`video_id`. Errores: 389 (no pudo bajar el archivo de la URL), 352 (formato no soportado) y 382 (archivo muy chico). Fuente: reference/ad-account/advideos.
- Creatividad: `object_story_spec.video_data {video_id, image_hash|image_url (miniatura), message, title, link_description, call_to_action}`. La miniatura no figura como obligatoria, pero todos los ejemplos de Meta la incluyen, así que se manda siempre. Fuente: reference/ad-creative-video-data, guía videoads.
- ⚠️ **No documentado**: el campo `status.video_status` de `/{video_id}`. Se lee de forma defensiva (si no viene, se sigue adelante).
- ⚠️ La página de especificaciones de Reels da 404. Usamos 9:16 1080×1920, H.264 con AAC estéreo y 12 s.

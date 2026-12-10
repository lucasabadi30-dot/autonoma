# Meta — Marketing API, Conversions API, Pages, Instagram, Ad Library

- **Estado**: 🟡 PARCIAL — versión, acceso, CAPI y Ad Library verificados; endpoints de campañas pendientes de leer en Etapa 9.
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
- **Campañas existentes**: «CBO testeo cepillo 9 en 1» (completada, ajena a AUTÓNOMA). **No crear ni modificar campañas sin orden del Dueño**: la Etapa 9 lanza sólo con aprobación explícita (human_task) hasta nuevo aviso.
- **Píxel**: 1189512626834780 «pixel shopify», con acceso parcial del system user (sin audiencias). No usar 2250617198860373.
- dumora.store es pública (sin contraseña).

# Tipo de cambio — API de estadísticas cambiarias del BCRA

- **Estado**: ✅ VERIFICADO (llamada real) — 2026-12-08
- **Doc oficial**: https://www.bcra.gob.ar/BCRAyVos/catalogo-de-APIs-banco-central.asp
- **Se necesita a partir de la Etapa**: 11
- **Regla**: nada de esta ficha se usa para codear hasta que tenga versión, endpoints, permisos, límites y fecha de verificación completos (regla 0.2.2).

## Supuestos del PROMPT_MAESTRO a confirmar

- [ ] Endpoint vigente, series, horario de publicación; segunda fuente de respaldo.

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

- API pública **Estadísticas cambiarias v1.0**, sin auth: `GET https://api.bcra.gob.ar/estadisticascambiarias/v1.0/Cotizaciones/USD?fechadesde=YYYY-MM-DD&fechahasta=YYYY-MM-DD`.
- Llamada real: 2026-12-04 → `tipoCotizacion: 1621.00` ARS/USD (el ejemplo del documento usa 1.700; sólo afecta tests).
- Respuesta: `results[].fecha`, `results[].detalle[].{codigoMoneda, tipoCotizacion}`. Segunda fuente de respaldo: pendiente de elegir.

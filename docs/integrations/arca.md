# ARCA — WSAA + WSFEv1 (Factura C)

- **Estado**: ❌ PENDIENTE DE VERIFICACIÓN — no se pudo leer la documentación oficial el 2026-12-08: la red de la sesión bloquea `www.afip.gob.ar, wsaahomo.afip.gov.ar, wswhomo.afip.gov.ar`.
- **Doc oficial**: https://www.afip.gob.ar/ws/documentacion/ws-factura-electronica.asp
- **Se necesita a partir de la Etapa**: 7
- **Regla**: nada de esta ficha se usa para codear hasta que tenga versión, endpoints, permisos, límites y fecha de verificación completos (regla 0.2.2).

## Supuestos del PROMPT_MAESTRO a confirmar

- [ ] Endpoints de homologación y producción de WSAA y WSFEv1 vigentes (post renombre AFIP→ARCA).
- [ ] `FECompUltimoAutorizado`, `FECAESolicitar` con `CbteTipo=11`, `Concepto=2`, `DocTipo=99/DocNro=0` y fechas de servicio.
- [ ] Especificación vigente del QR de comprobantes.
- [ ] Librería `@afipsdk/afip.js`: mantenimiento, licencia y si requiere servicio pago.
- [ ] Vencimiento de certificados y TTL de token/sign.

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

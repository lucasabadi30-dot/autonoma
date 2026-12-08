# ARCA — WSAA + WSFEv1 (Factura C)

- **Estado**: 🟡 PARCIAL — arquitectura y servicio verificados; manuales técnicos (PDF) pendientes de leer en Etapa 7.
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

## Verificado 2026-12-08 (afip.gob.ar/ws)

- El Dueño es **monotributista** → **Factura C** por **`wsfev1`** (sirve para comprobantes A, B, C y M sin detalle de ítems; CAE). ✅
- SOAP sobre HTTPS. **WSAA** entrega un Ticket de Acceso (TA) por servicio con validez de **12 horas** → cachear token/sign hasta vencer.
- Hay manuales nuevos por la **RG N° 5.616/2024** (adecuaciones de facturación electrónica) → leerlos antes de implementar (cambios en campos de IVA/condición del receptor).
- La URL de especificación del QR del documento da 404 → buscar la vigente en Etapa 7.

# Trigger.dev v4

- **Estado**: ✅ VERIFICADO — 2026-12-08
- **Doc oficial**: https://trigger.dev/docs
- **Se necesita a partir de la Etapa**: 1
- **Regla**: nada de esta ficha se usa para codear hasta que tenga versión, endpoints, permisos, límites y fecha de verificación completos (regla 0.2.2).

## Supuestos del PROMPT_MAESTRO a confirmar

- [ ] Plan y precio vigentes; concurrencia; cantidad de schedules; duración máxima de tarea.
- [ ] Soporte de imágenes con Chromium/FFmpeg/LibreOffice (build extensions).
- [ ] Cron con zona horaria.
- [ ] Si tiene endpoints HTTP entrantes (el documento manda el webhook de Anthropic al worker; ver ADR-0002 D6).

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

## Verificado 2026-12-08 (fuente: trigger.dev/pricing)

- Versión actual mostrada: **Trigger.dev v4.9.4**.
| Plan | USD/mes | Créditos incluidos | Concurrencia | Schedules | Logs |
|---|---|---|---|---|---|
| Free | 0 | 5 | 20 runs | **10** | 1 día |
| Hobby | 10 | 10 | 50 runs | 100 | 7 días |
| Pro | 50 | 50 | 200+ (USD 10 / 50 extra) | 1.000+ | 30 días |
- Los ~13 jobs de §9.2 + jobs de pipeline superan 10 schedules → **mínimo plan Hobby**; recomendado **Pro** en producción (retención de logs 30 días para auditoría). → ADR-0003 M3.

## Verificado 2026-12-08 (docs)

- Build extensions oficiales: **`playwright`**, `puppeteer`, **`ffmpeg`**, **`aptGet`** (paquetes de sistema → LibreOffice headless, fuentes), `additionalPackages`, `syncVercelEnvVars`. ✅ cubre el render del worker.
- **Sin duración máxima** de run; hay que fijar `maxDuration` default en `trigger.config.ts` (mínimo 5 s).
- Scheduled tasks con cron (declarativas o imperativas). Zona horaria: soportada (ver tasks/scheduled).
- Recepción de webhooks HTTP propios: no es el modelo de Trigger.dev → se confirma ADR-0002 D6 (los webhooks entran por ops-api/storefront y encolan).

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

## Verificado 2026-12-09 (render de productos, Etapa 4 — ADR-0010)

- `build.external: [...]`: paquetes fuera del bundle, agregados a un `package.json` generado con la versión de `node_modules`. La doc **no** dice si los archivos internos de un paquete externo se pueden leer con `fs` o `require.resolve` → lo cubre el autodiagnóstico `product-render-selftest` después de cada deploy.
- `playwright()` (`@trigger.dev/build/extensions/playwright`): opciones `browsers` (default `["chromium"]`), `headless` (default `true`) y `version` (se detecta de las dependencias; una versión distinta "rompe"). En el build fija `PLAYWRIGHT_BROWSERS_PATH=/ms-playwright`. Sólo afecta build y deploy, no `trigger dev`.
- `aptGet({ packages: [...] })` (`@trigger.dev/build/extensions/core`): instala paquetes del sistema en la imagen. Se usa `libreoffice-calc-nogui`.
- Máquinas: `micro` 0,25/0,25; `small-1x` (default) 0,5/0,5; `small-2x` 1/1; **`medium-1x` 1 vCPU / 2 GB**; `medium-2x` 2/4; `large-1x` 4/8; `large-2x` 8/16. Se fija con `machine: "medium-1x"` en la tarea.
- **Hallado en el deploy (2026-12-09)**: el bundler no sigue `createRequire()`; un paquete leído así (Paged.js, fuentes @fontsource) **no** queda instalado aunque figure en `external`. El propio build lo avisa y pide `additionalPackages({ packages: [...] })` (`@trigger.dev/build/extensions/core`). Se instalan con versión fija.
- **Límite de deploys del plan Free**: "This organization has reached its deploy limit for now". El deploy falla en `Failed to initialize deployment`; se reintenta más tarde con `deploy-staging` → `workflow_dispatch` `worker=true`.

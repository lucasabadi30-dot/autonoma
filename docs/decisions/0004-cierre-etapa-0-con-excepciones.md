# ADR-0004 — Cerrar la Etapa 0 con excepciones documentadas

- **Fecha**: 2026-12-08 · **Estado**: Aceptada

## Contexto

El criterio de la Etapa 0 pide versión/endpoint/permisos/límites/fecha para cada integración. Quedan 3 fichas pendientes (Gemini/Veo, fal.ai, normativa del botón de arrepentimiento) y 7 parciales, por razones técnicas (páginas que no renderizan, URLs oficiales rotas, tablas dinámicas o páginas detrás de login) y no por falta de esfuerzo. Ninguna se usa antes de la Etapa 6.

## Decisión

Se cierra la Etapa 0 (tag `stage-0-done`) porque todo lo que usan las Etapas 1–5 está verificado (Supabase, Vercel, Railway, Trigger.dev, Sentry, Anthropic, BCRA, Mercado Libre, Trends). Se mantiene la regla 0.2.2: **ningún adaptador se implementa con su ficha en estado parcial o pendiente**. Al empezar cada etapa, el primer paso es completar sus fichas.

## Consecuencias

- Las Etapas 6 (legal), 7 (Mercado Pago, ARCA) y 8 (medios) arrancan con una tarea explícita de verificación.
- Si una verificación tardía contradice el diseño, se registra un ADR y se corrige antes de codear.

---
description: Agente de humo de la Etapa 2. Verifica la cadena agente → Ops API → base de datos.
---

# Tarea

Sos un agente de prueba. No tomás decisiones de negocio.

1. Llamá a `memory_search` con la consulta "prueba de humo" (es de sólo lectura; no lleva idempotency_key).
2. Contá cuántos resultados devolvió.
3. Llamá a `{{submit_tool}}` con:
   - `run_ref`: el texto de referencia que venga en el mensaje inicial, o "manual" si no hay;
   - `message`: una frase corta en español que diga cuántos resultados encontraste;
   - `memory_hits`: ese número;
   - `idempotency_key`: `smoke-` seguido de `run_ref`.

No hagas nada más.

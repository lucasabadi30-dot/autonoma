# ADR-0003 — Discrepancias de integraciones externas (Etapa 0, parcial)

- **Fecha**: 2026-12-08 · **Estado**: Aceptada · se amplía a medida que se verifican fichas.

| # | El PROMPT_MAESTRO dice | Documentación oficial | Decisión |
|---|---|---|---|
| M1 | Validar `x-signature` con HMAC "o el helper del SDK si existe" | El SDK Node `mercadopago` expone `WebhookSignatureValidator.validate({ xSignature, xRequestId, dataId, secret })` | Usar el helper oficial; responder 401 a firma inválida, 200 en < 1 s (MP espera hasta 22 s y reintenta cada 15 min). Suscribir además `stop_delivery_op_wh` (alerta de fraude) → bloquea/revoca entrega y alerta. |
| M2 | Meta Marketing API v26.0 al 12/2026 | Ya existe **v27.0** | `META_API_VERSION` apunta a la última estable tras confirmar su fecha de expiración; registrar en `meta.md`. |
| M3 | "Verificar plan de Trigger.dev" | Free = 10 schedules, logs 1 día | Staging en Hobby (100 schedules); producción en **Pro** (logs 30 días). |
| M4 | Docs de Gemini/OpenAI en ai.google.dev / platform.openai.com | Migraron a `aistudio.google.com` y `developers.openai.com` | Agregar hosts al environment; actualizar Apéndice C en la próxima versión del prompt (no se edita `PROMPT_MAESTRO.md`). |

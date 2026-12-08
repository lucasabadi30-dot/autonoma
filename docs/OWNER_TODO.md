# OWNER_TODO — lo que sólo el Dueño puede hacer

> Ordenado por qué bloquea primero. Marcá `[x]` y anotá fecha/ID cuando esté hecho. Nunca pegues claves ni contraseñas en este archivo ni en el chat: las credenciales se cargan directo en cada plataforma o en el gestor de secretos.

## 🔴 Bloquean YA (Etapa 0 → 1)

- [ ] **1. Repositorio GitHub privado** (`autonoma`) y conectarlo a esta sesión de Claude Code. Sin esto el trabajo vive en un contenedor efímero y se pierde.
- [ ] **2. Red de la sesión**: permitir los hosts de documentación (Mercado Pago, Meta, Google, Trigger.dev, Supabase, Vercel, Resend, ARCA, etc.) para terminar la verificación de la Etapa 0. Claude te lo propone como un environment nuevo; sólo tenés que aprobarlo.
- [ ] **3. Situación fiscal** (responder aunque sea "todavía no"): ¿estás inscripto en ARCA? ¿monotributo u otra figura? ¿jurisdicción de IIBB? Define si la facturación (Etapa 7) se construye ya contra homologación o queda en `not_required` con alerta.

## 🟠 Bloquean la Etapa 1 (infraestructura)

- [ ] **4. Anthropic** — cuenta en Claude Console, API key, créditos, **dos workspaces** (`staging`, `production`), límite de gasto mensual del workspace configurado en Console.
- [ ] **5. Supabase** — organización + 2 proyectos (`autonoma-staging`, `autonoma-prod`); plan Pro en prod.
- [ ] **6. Vercel** — equipo (plan Pro), conectar el repo.
- [ ] **7. Railway** (o Fly.io si preferís) — cuenta para `ops-api`.
- [ ] **8. Trigger.dev** — cuenta y proyecto (verificar plan con Claude cuando la red esté habilitada).
- [ ] **9. Sentry** — organización y 4 proyectos (storefront, dashboard, ops-api, worker).
- [ ] **10. Dominio de la casa** — comprado; DNS en **Cloudflare** (opcional: token de API acotado a DNS de esa zona).

## 🟡 Bloquean la Etapa 2 (agentes)

- [ ] **11. Webhook de Managed Agents**: en Console → Manage → Webhooks, alta del endpoint `https://<ops-api>/internal/anthropic/webhook` (te paso la URL exacta en la Etapa 2) y guardar el secreto `whsec_…` en los secretos de ops-api como `ANTHROPIC_WEBHOOK_SIGNING_KEY`. Se muestra una sola vez.

## 🟡 Bloquean Etapas 6–7 (tienda, pagos, entrega, facturación)

- [ ] **12. Resend** — cuenta y dominio de envío verificado (SPF/DKIM/DMARC).
- [ ] **13. Mercado Pago** — cuenta vendedor verificada; aplicación en "Tus integraciones"; credenciales de **prueba** y de **producción**; Webhooks configurados (URL te la paso en Etapa 7) y secreto de firma; decidir plazo de liberación / costo.
- [ ] **14. ARCA** (si corresponde por el punto 3) — punto de venta para Web Services; certificado digital WSAA de **homologación** y de **producción**. Consultá con tu contador: Concepto de facturación, IIBB, IVA y percepciones sobre la pauta de Meta.
- [ ] **15. Abogado** — revisar términos, privacidad (Ley 25.326 e inscripción de base de datos), política de reembolsos y botón de arrepentimiento (borradores en `docs/legal/`).
- [ ] **16. Datos del vendedor** para legales: razón social/nombre y CUIT a mostrar.

## 🟡 Bloquean Etapa 8 (creatividades)

- [ ] **17. Google Cloud** — proyecto con Gemini API (Veo/Imagen) y facturación; solicitar acceso a Google Trends API alpha.
- [ ] **18. OpenAI** — API key (imágenes).
- [ ] **19. fal.ai y/o Higgsfield API** — clave y saldo.
- [ ] **20. ElevenLabs** — plan con API.

## 🟡 Bloquean Etapa 9 (Meta Ads)

- [ ] **21. Meta** — Business Manager (verificación del negocio); cuenta publicitaria en **ARS** con medio de pago y **límite de gasto de la cuenta**; app Business con Marketing API; **system user** con token y activos asignados; 2FA.
- [ ] **22. Por cada marca** (el sistema te genera la tarea con todo listo para descargar): Página de Facebook, píxel/dataset, Instagram profesional (opcional).
- [ ] **23. Límites financieros iniciales** (en el panel): tope mensual, tope diario, tope por producto, umbral de aprobación. Hasta entonces todo queda en 0 = sin gasto.

## ⚪ Opcionales / posteriores

- [ ] **24. Telegram bot** para alertas críticas (token + chat id).
- [ ] **25. Uptime monitor** (Better Stack o UptimeRobot).
- [ ] **26. SerpApi** (fallback de tendencias), proveedor de inteligencia publicitaria con datos licenciados, app de Mercado Libre.
- [ ] **27. 2FA** activado en todas las cuentas anteriores.

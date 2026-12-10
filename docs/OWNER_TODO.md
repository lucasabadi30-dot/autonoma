# OWNER_TODO — lo que sólo el Dueño puede hacer

> Ordenado por qué bloquea primero. Marcá `[x]` y anotá fecha/ID cuando esté hecho. Nunca pegues claves ni contraseñas en este archivo ni en el chat: las credenciales se cargan directo en cada plataforma o en el gestor de secretos.

> Claves y contraseñas: nunca por chat ni en este archivo. Cuando una cuenta esté lista, avisá "ya está X" y se cargan por formulario seguro o en los secretos de cada servicio.

## ℹ️ Para mirar (no son tareas)

- **Panel de oportunidades** (Etapa 3): `https://autonoma-dashboard-beige.vercel.app/oportunidades`. Usuario: cualquiera. Contraseña: Vercel → proyecto `autonoma-dashboard` → Settings → Environment Variables → `DASHBOARD_PASSWORD`. La genera el deploy y nunca pasa por el chat.
- **Gasto de IA**: cada corrida queda en `agent_runs` con tokens y costo. El tope mensual lo pone el límite del workspace `staging` en Claude Console. El costo diario de la investigación es de hasta USD 5,5 (ADR-0009); con los datos de los primeros 3 días se ajusta la frecuencia.

## 📦 Lote único para cerrar staging (Etapas 1–2) — pedido 2026-12-09 (A–E hechos el mismo día)

Todo va como **secreto del environment `staging`** de GitHub (<https://github.com/lucasabadi30-dot/autonoma/settings/environments>); Claude automatiza el resto desde GitHub Actions (crear servicios, variables, dominios, deploys, agentes).

- [x] A. `RAILWAY_API_TOKEN` — token de cuenta de Railway (railway.com/account/tokens).
- [x] B. `VERCEL_TOKEN` — token de Vercel (vercel.com/account/settings/tokens).
- [x] C. `ANTHROPIC_API_KEY` — key del workspace `staging` de Claude Console, con límite de gasto mensual.
- [x] D. `TRIGGER_SECRET_KEY` — secret key del entorno *Production* del proyecto "Claude Code" de Trigger.dev.
- [x] E. (Opcional) `SENTRY_AUTH_TOKEN` + variable `SENTRY_ORG`.
- [x] **F. Créditos de Anthropic** — ✅ hecho 2026-12-09 (USD 20 cargados). Etapa 2 cerrada con corridas reales.

Webhook de Anthropic (#11) y dominio (#10): no hacen falta para cerrar las Etapas 1–2 (la conciliación cada 10 min cierra las corridas). Lo siguiente que requiere al Dueño es la Etapa 7 (Mercado Pago, ARCA, contador).

## 🔴 Bloquean YA (Etapa 0 → 1)

- [x] **1. Repositorio GitHub privado** — `lucasabadi30-dot/autonoma`, conectado y con push verificado (2026-12-08).
- [x] **2. Red de la sesión** — environment `autonoma` aprobado (2026-12-08). Pendiente sumar `aistudio.google.com` y `developers.openai.com`.
- [x] **3. Situación fiscal** — monotributo (2026-12-08) → Factura C. Pendiente con tu contador: jurisdicción de IIBB y Concepto de facturación.

## 🟠 Bloquean la Etapa 1 (infraestructura)

- [ ] **4. Anthropic** ([platform.claude.com](https://platform.claude.com)) — cuenta en Claude Console, API key, créditos, **dos workspaces** (`staging`, `production`), límite de gasto mensual del workspace configurado en Console.
- [ ] **5. Supabase** ([supabase.com/dashboard](https://supabase.com/dashboard)) — organización + 2 proyectos (`autonoma-staging`, `autonoma-prod`); plan Pro en prod. ✅ staging hecho 2026-12-09 (proyecto existente en us-west-2, `DATABASE_URL` en GitHub `staging`, migraciones aplicadas). Falta prod.
- [ ] **6. Vercel** ([vercel.com/signup](https://vercel.com/signup)) — equipo (plan Pro), conectar el repo.
- [ ] **7. Railway** ([railway.com](https://railway.com); o Fly.io si preferís) — cuenta para `ops-api`.
- [ ] **8. Trigger.dev** ([cloud.trigger.dev](https://cloud.trigger.dev)) — cuenta y proyecto ✅ (`TRIGGER_PROJECT_REF` y `TRIGGER_ACCESS_TOKEN` en GitHub `staging`). Plan Free: un proyecto por entorno (ADR-0007).
  - [x] **8a. Cargar una tarjeta** (hecho 2026-12-09) para habilitar los créditos Free: <https://cloud.trigger.dev/orgs/lucas-bf1c/select-plan/card>. Según Trigger.dev es sólo verificación y no cobra (mensaje del deploy 2026-12-09). Sin esto el deploy del worker falla con "Unlock your Free tier credits to deploy". Lo hace el Dueño: Claude no carga datos de pago.
  - [x] 8b. Nombre del proyecto: el Dueño lo dejó como "Claude Code" (cosmético).
- [ ] **9. Sentry** ([sentry.io/signup](https://sentry.io/signup/)) — organización y 4 proyectos (storefront, dashboard, ops-api, worker).
- [x] **10. Dominio de la casa** — ✅ **`dumoshop.com`** (el de la tienda Shopify, DNS en Shopify; decidido por el Dueño 2026-12-09, no se compra otro; secreto `HOUSE_DOMAIN` cargado). Las marcas van como `<marca>.dumoshop.com` y el mail como `mail.dumoshop.com`. Los registros DNS los carga el Dueño **a mano** donde hoy administra `dumoshop.com` (Shopify → Configuración → Dominios, o el registrador), **sin tocar los registros existentes**. Claude abre una tarea en el panel con el registro exacto cuando la tienda de cada marca esté lista (Etapa 6). Sin Cloudflare (ADR-0011).

## 🟡 Bloquean la Etapa 2 (agentes)

- [ ] **11. Webhook de Managed Agents**: en Console → Manage → Webhooks, alta del endpoint `https://<ops-api>/internal/anthropic/webhook` (te paso la URL exacta en la Etapa 2) y guardar el secreto `whsec_…` en los secretos de ops-api como `ANTHROPIC_WEBHOOK_SIGNING_KEY`. Se muestra una sola vez.

## 🔴 Pedido 2026-12-09 (Etapa 4, fábrica de productos)

- [x] **G. `SUPABASE_SECRET_KEY`** — ✅ cargada en `staging` (Dueño, 2026-12-09). — Supabase → proyecto de staging → Settings → API Keys → *secret key* (`sb_secret_…`). Cargarla como secreto del environment `staging` de GitHub (<https://github.com/lucasabadi30-dot/autonoma/settings/environments>). Sirve para guardar los PDF/XLSX generados en un bucket **privado**. La URL del proyecto se deduce sola de `DATABASE_URL`.

- [ ] **H. Créditos de Anthropic para la Etapa 4** — saldo informado por el Dueño 2026-12-09: **USD 18,80** (alcanza para el primer producto; no cargar hasta que Claude mida su costo real). — Estimación por producto (e-book de ~40 páginas útiles + planilla/calendario + bono): **USD 8–12** (arquitecto con Opus, ~5 sesiones de redacción y ~5 de verificación con Sonnet, cumplimiento con Haiku, rúbrica). El criterio pide **2 productos** → ~USD 20, más la investigación (lun, mié y vie; medido USD 1,28 por ciclo antes de pasar el investigador a Haiku). Con los créditos actuales alcanza para el primero; para el segundo probablemente haga falta cargar ~USD 20 más en <https://console.anthropic.com> → Billing. Claude arranca de a un producto y anota el costo real medido en `docs/STATUS.md` antes de pedir más.

## 🛒 Pedido 2026-12-10 — vender por Shopify con una sola marca (ADR-0012)

- [x] **I. App «autonoma» en el Dev Dashboard de Shopify** ✅ 2026-12-10 (versión autonoma-1, instalada, secretos cargados). Versión **autonoma-3** aceptada en Dumo con los 3 scopes legales ✅. Quedó `write_orders` en lugar de `read_orders` (incluye lectura; el código sólo lee pedidos). con scopes `write_products`, `write_files`, `read_orders`, `read_publications`, `write_publications`, `write_legal_policies` (*), `write_online_store_pages` (*), `write_online_store_navigation` (*) (los 3 últimos: políticas y botón de arrepentimiento, ADR-0013); datos protegidos sólo nivel 1; instalada en Dumo. Secretos `SHOPIFY_CLIENT_ID` y `SHOPIFY_CLIENT_SECRET` en GitHub `staging`.
- [x] **I-bis. Nombre legal y CUIT del vendedor** ✅ 2026-12-10 como secretos `SELLER_LEGAL_NAME` y `SELLER_CUIT` en GitHub `staging` (salen en Contacto y Términos de la tienda; la ley de defensa del consumidor los pide). No se escriben en el repo.
- [x] **J. Una Página de Facebook y un píxel para todo** ✅ 2026-12-10: Página «Dumo shop» 1429310930272230, píxel «pixel shopify» 1189512626834780 (cargados en `defaults.yaml`; el seed los pone en la marca Dumo y la activa). El píxel «Pixel Dumo Shopify» 2250617198860373 no se usa. El system user tiene acceso parcial al píxel (sin audiencias): alcanza para anuncios de conversión., conectados a Shopify con el canal «Facebook e Instagram». Pasar los dos IDs (no son secretos).
- [x] **K. Mercado Pago activo como medio de pago en Shopify.** ✅ 2026-12-10 (Tarjetas + Checkout Pro).
- [x] **L. Pegar el link de descarga en el email de confirmación** ✅ 2026-12-10 (falta el pedido de prueba real). Pasos originales (una vez): Shopify → Configuración → Notificaciones → **Confirmación de pedido** → Editar código → pegar este bloque justo antes de la lista de productos y guardar. Después hacé un pedido de prueba y abrí el link (si no muestra los archivos, avisá).

  ```liquid
  {% assign autonoma_oid = order.id | default: id %}
  {% assign autonoma_num = order.order_number | default: order_number %}
  <p style="margin:16px 0"><a href="https://ops-api-production-0213bc43.up.railway.app/d/{{ autonoma_oid }}?n={{ autonoma_num }}" style="background:#1f4e5f;color:#fff;padding:12px 18px;border-radius:8px;text-decoration:none;display:inline-block">Descargá tus archivos</a></p>
  <p style="font-size:13px;color:#555">Si el pago todavía no se acreditó, el enlace te avisa: volvé a abrirlo en unos minutos.</p>
  ```

- [ ] **Verificación de identidad de la cuenta publicitaria** act_1086802057735807 (persona física, DNI + selfie): en curso, falta que subas el DNI. La verificación del negocio **no aplica** (no hay empresa registrada; no bloquea anuncios).
- [ ] *(Opcional, recomendado)* **Límite de gasto de la cuenta publicitaria** en Meta (Facturación → Límite de gasto de la cuenta), p. ej. USD 150: red de seguridad por encima del tope diario que pone el código.
- [ ] **M. Revisión legal (antes de subir el presupuesto de anuncios)**: un abogado revisa los textos que Claude carga solo en la tienda (Términos, Reembolsos, Privacidad, Entrega, Contacto y la página «Botón de arrepentimiento»; fuente en `packages/product-build/src/legal.ts`). Son **borrador**.
- [ ] **N. Arrepentimientos**: cuando llegue un mail «[Dumo] Arrepentimiento ARR-…», reembolsá el pedido desde Shopify (Pedidos → Reembolsar). Claude no toca dinero.

## 💲 Costos a decidir (recomendación de Claude, 2026-12-09)

- **OpenAI, fal y Higgsfield (USD 0)**: no cargar todavía. Recién en la Etapa 8 (creatividades) hacen falta, y alcanza con **uno** para imágenes; Claude pide el monto exacto ahí.
- **ElevenLabs Starter (USD 6/mes)**: no por ahora. Sólo hace falta para anuncios con voz (Etapa 8) por la licencia comercial.
- **Anthropic (USD 18,80)**: el primer producto consume ~USD 8–12 y va a bajar de USD 15. Recargar **USD 20** cuando Claude avise con el costo real del primer producto.

## 🟢 Marcas (Etapa 5) — llegan solas al panel

- Cuando el sistema cree una marca, en **panel → `/marcas`** aparecen 3 tareas con los pasos: Página de Facebook, píxel e Instagram (opcional). Al terminar cada una, pegás el **ID** (número) en el formulario de la misma tarea. Nunca hace falta pegar contraseñas ni tokens. El kit (logo, portada, perfil, guía) se baja desde el mismo panel.

## 🔑 Cuentas que ya existen (2026-12-09)

Mercado Pago, ARCA (descartado), Google Cloud, OpenAI, fal/Higgsfield, ElevenLabs y Meta Business con cuenta publicitaria. No se vuelven a pedir: al llegar a cada etapa, Claude arma **un solo lote** con los nombres exactos de los secretos a cargar en GitHub `staging` (nunca por chat).

## 🟡 Bloquean Etapas 6–7 (tienda, pagos, entrega, facturación)

- [x] **12. Resend** — ✅ `mail.dumoshop.com` **verificado** (DKIM + 2 CNAME de envío; `_dmarc` ya existía con `p=none`). `RESEND_API_KEY` en `staging` (Dueño, 2026-12-09).
- [x] **13. Mercado Pago** — ✅ **hecho 2026-12-09**: producción activada, app «autonoma» (Checkout Pro), `MP_ACCESS_TOKEN`/`MP_PUBLIC_KEY`/`MP_WEBHOOK_SECRET` en `staging` y `MP_ACCESS_TOKEN`/`MP_PUBLIC_KEY` en `production`; webhook de prueba en `https://autonoma-storefront.vercel.app/api/webhooks/mercadopago` (evento `payment`); liberación a 10 días, comisión 4,39 % + IVA. (Texto original:) cuenta existente (Dueño, 2026-12-09); falta cargar credenciales en la Etapa 7 (lote único con nombres exactos). ([panel de desarrolladores](https://www.mercadopago.com.ar/developers/panel)) — cuenta vendedor verificada; aplicación en "Tus integraciones"; credenciales de **prueba** y de **producción**; Webhooks configurados (URL te la paso en Etapa 7) y secreto de firma; decidir plazo de liberación / costo.
- [x] **14. ARCA** — ❌ **descartado por el Dueño (2026-12-09): el sistema no usa ARCA.** La facturación electrónica no se automatiza; si corresponde facturar (monotributo), la hace el Dueño por fuera del sistema. La Etapa 7 sale sin integración ARCA (ver ADR cuando se llegue).
- [ ] **15. Abogado** — revisar términos, privacidad (Ley 25.326 e inscripción de base de datos), política de reembolsos y botón de arrepentimiento (borradores en `docs/legal/`).
- [ ] **16. Datos del vendedor** para legales: nombre y CUIT ✅ informados (2026-12-09; el CUIT no se copia acá, va como configuración en la Etapa 6). Domicilio a mostrar: **Alfredo Bufano 1557, CABA, Buenos Aires** ✅. Email de contacto público: **dumoshop.ar@gmail.com** ✅.

## 🟡 Bloquean Etapa 8 (creatividades)

- [ ] **17. Google Cloud** — ✅ cuenta existente (Dueño, 2026-12-09) ([console.cloud.google.com](https://console.cloud.google.com)) — proyecto con Gemini API (Veo/Imagen) y facturación; solicitar acceso a Google Trends API alpha.
- [ ] **18. OpenAI** — `OPENAI_API_KEY` en `staging` ✅; **saldo USD 0, sin medio de pago** (decisión de costo abajo). Cuenta existente (Dueño, 2026-12-09) ([platform.openai.com](https://platform.openai.com)) — API key (imágenes).
- [ ] **19. fal.ai y/o Higgsfield API** — `FAL_KEY`, `HIGGSFIELD_KEY_ID`/`HIGGSFIELD_KEY_SECRET` en `staging` ✅; **saldo USD 0** en ambos (decisión de costo abajo).
- [ ] **20. ElevenLabs** — `ELEVENLABS_API_KEY` en `staging` ✅; plan **Free** (10.000 créditos, API sí, **sin licencia comercial**: no sirve para anuncios hasta pasar a Starter). Cuenta existente (Dueño, 2026-12-09) ([elevenlabs.io](https://elevenlabs.io)) — plan con API.

## 🟡 Bloquean Etapa 9 (Meta Ads)

- [ ] **21b. Meta bloqueó el acceso por API (2026-12-10 ~15:30 UTC)** — todas las llamadas del system user (cuenta, Página, píxel) devuelven código 200 «API access blocked»; a las 12:37 funcionaban. La causa la muestra Meta: revisar [developers.facebook.com](https://developers.facebook.com) → app «autonoma» (aviso de restricción) y [Business Support Home](https://business.facebook.com/business-support-home) (restricciones de la app, del negocio o de la cuenta). Probable relación con la verificación pendiente. Hasta que se levante, la campaña no se puede crear; el resto sigue.
- [ ] **21. Meta** — ✅ **casi todo hecho (Dueño, 2026-12-09)**: app «autonoma» (Marketing API, porfolio dumo.ar), system user «autonoma-staging» con la cuenta publicitaria `act_1086802057735807` «Dumo shop» (**USD**, con medio de pago) y la app; token sin vencimiento (`ads_management`, `ads_read`, `business_management`, `pages_manage_ads`, `pages_read_engagement`, `pages_show_list`) y `META_*` en `staging`. Sin límite de gasto de cuenta: el tope de **USD 20/día** se aplica como presupuesto diario de campaña (lo hace cumplir el Gobernador en código). **Falta: verificación del negocio** (razón social, dirección, teléfono y documentos), sin apuro hasta la Etapa 9. (Texto original:) ([business.facebook.com](https://business.facebook.com), [developers.facebook.com](https://developers.facebook.com)) — Business Manager (verificación del negocio); cuenta publicitaria en **ARS** con medio de pago y **límite de gasto de la cuenta**; app Business con Marketing API; **system user** con token y activos asignados; 2FA.
- [ ] **22. Por cada marca** (el sistema te genera la tarea con todo listo para descargar): Página de Facebook, píxel/dataset, Instagram profesional (opcional).
- [ ] **23. Límites financieros iniciales** (en el panel): tope mensual, tope diario, tope por producto, umbral de aprobación. Hasta entonces todo queda en 0 = sin gasto.

## ⚪ Opcionales / posteriores

- [x] **24. Telegram bot** — ❌ descartado por el Dueño (2026-12-09). Las alertas críticas van por email (Resend) al `OWNER_EMAIL`.
- [x] **25. Uptime monitor** — ✅ UptimeRobot cada 5 min sobre `/api/health` del storefront y del panel, aviso por email (2026-12-09). El heartbeat del worker es pago: se reemplaza por el chequeo de heartbeat que ya corre en cada deploy y una alerta interna si el cron no late.
- [ ] **26. Investigación** — `SERPAPI_KEY` ✅ en `staging`. Mercado Libre: no deja crear apps sin permiso de OpenPlatform (queda sin API; el investigador usa la búsqueda pública). Google Trends API alpha: formulario sin completar (opcional: <https://developers.google.com/search/apis/trends>).
- [x] **27. 2FA** — ❌ descartado por el Dueño (2026-12-10): no se piden más tareas chicas de seguridad de cuentas.

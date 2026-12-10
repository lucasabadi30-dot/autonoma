# ADR-0012 — Vender por la tienda Shopify «Dumo», con una sola marca, una Página y un píxel

- **Estado**: aceptado — 2026-12-10 (pedido del Dueño)
- **Contexto**: el Dueño pidió vender por la tienda de Shopify que ya tiene: misma tienda, mismas páginas, cada producto como publicación de Shopify, y el anuncio abriendo la página del producto. También pidió **una sola Página de Facebook** para todo, para automatizar sin trabas. Esto reemplaza partes de §13 (una marca por nicho), §14 (storefront propio multimarca) y §14.3 (checkout propio con Mercado Pago).

## Fuentes verificadas (shopify.dev, 2026-12-10, con el conector de Shopify)

- **Autenticación.** Las apps «custom» creadas en el admin ya no se pueden crear. Para las tiendas de la propia organización se usa una app del Dev Dashboard con el grant `client_credentials`:
  - se pide el token con `POST https://{shop}.myshopify.com/admin/oauth/access_token`;
  - el token dura 24 h.
- **Datos protegidos de clientes.** Las apps creadas por el comerciante necesitan un plan Grow o superior para el nivel 2 (nombre, email, teléfono, dirección).
  - La tienda es **Basic**: el sistema **no puede leer el email del comprador**. Por eso la entrega no la manda el sistema por mail (decisión 4).
  - El nivel 1 (la orden sin datos personales) sí está disponible.
- **Admin GraphQL `2026-10`.** Las operaciones se validaron contra el esquema de la tienda:
  - `productSet`, con `identifier.handle` para crear o actualizar, variantes, metafields y `inventoryItem.requiresShipping`;
  - `publishablePublish`;
  - `publications { catalog { title } }` (`Publication.name` está deprecado);
  - `order { displayFinancialStatus cancelledAt lineItems { variantTitle product { metafield } } }`.
- **La tienda.** Dumo, `1jeymn-0w.myshopify.com`, plan Basic, ARS, dominio principal `dumora.store`.
  - Ya tiene los canales «Tienda online» y «Facebook & Instagram».

## Decisiones

1. **Una sola marca, «Dumo».**
   - `max_active_brands: 1`.
   - El seed crea la marca con sus 2 tareas: el ID de la Página y el ID del píxel.
   - El pipeline la asigna **en código** a cada producto (`assign_brand`), sin sesión de agente, y registra `brand_reused` en `decisions`.
   - El agente `brand-designer` y el kit quedan para cuando haya más de una marca.
2. **Publicación en Shopify (`page_published`).**
   - Después de `offer_set`, la tarea `product-publish` del worker publica el producto en la tienda online y en el catálogo de Facebook & Instagram:
     - el handle es el slug del producto;
     - lleva el metafield `autonoma.product_id`;
     - es un producto digital, sin envío ni stock.
   - Variantes:
     - «Versión completa» = oferta principal (primera variante y la que viene elegida por defecto);
     - «Versión completa con bono» = principal + bono. El bono nunca viene preseleccionado (§14.3).
   - La descripción se arma **sin LLM**, a partir del índice aprobado:
     - qué logra, qué incluye, capítulos, el bono opcional, para quién es y para quién no, cómo se recibe y los descargos;
     - pasa por el detector de prueba social inventada;
     - no tiene sección de testimonios.
   - Hasta 3 intentos. Si faltan las credenciales, no cuenta como intento: el pipeline espera.
   - Queda registrado en `pages` (`/products/<handle>`, versión y publicada) y en `quality_report.listing`.
3. **Cobro: lo hace Shopify** con el medio de pago que tenga activo (Mercado Pago).
   - El dinero no pasa por un LLM ni por el sistema.
   - La integración directa con Mercado Pago (Etapa 7) queda sin usar mientras se venda por Shopify.
4. **Entrega.**
   - El email de confirmación de Shopify lleva un enlace a `GET /d/<order id>?n=<número de pedido>` en ops-api.
   - En cada visita, ops-api lee la orden en Shopify (nivel 1, sin datos personales). Entrega solo si se cumplen todas estas condiciones:
     - la orden está pagada y no cancelada;
     - el número de pedido coincide;
     - las líneas son productos del sistema;
     - el bono, solo si se compró la versión con bono.
   - Genera URLs firmadas de 600 s del bucket privado `products`.
   - Registra cada enlace en `download_events.external_order`. Tope: 60 enlaces por orden.
   - Si el pago está pendiente, la página lo dice y el comprador vuelve al mismo enlace.
5. **Una Página de Facebook y un píxel.**
   - El píxel y la API de conversiones los instala el canal «Facebook & Instagram» de Shopify, no el sistema.
   - Los IDs se cargan en `/marcas` (o los pasa el Dueño).
6. **Lo que deja de aplicar de §14:**
   - el storefront propio multimarca, el middleware de host y la biblioteca de secciones;
   - los subdominios por marca (y la tarea de DNS);
   - el checkout propio con el bono como checkbox.
   - `apps/storefront` queda como está (health y webhook de prueba), sin uso para vender.
   - Las políticas legales (términos, privacidad, reembolsos, arrepentimiento) van como páginas y políticas de la tienda Shopify (pendiente).

## Riesgos y pendientes

- **El enlace de descarga se basa en el ID de la orden más su número.** No es un secreto fuerte. Lo mitigan:
  - el ID de orden de Shopify es largo y disperso;
  - se exige que la orden esté pagada y contenga el producto;
  - los enlaces duran 10 min;
  - hay un tope de 60 por orden.
  - Si aparece abuso, se pasa a un token firmado con la app de Shopify Digital Downloads, o al plan Grow para mandar el mail desde el sistema.
- **Las variables Liquid del email** (`order.id`, `order.order_number`) se confirman con un pedido de prueba.
- **Imágenes del producto**: la publicación sale sin imagen hasta la Etapa 8 (creatividades).

# ADR-0011 — Marcas (Etapa 5): regla 13.1 en código, kit generado sin navegador y subdominios de `dumoshop.com`

- **Estado**: aceptado — 2026-12-09
- **Contexto**: Etapa 5 de §23. Para cada producto aprobado hay que decidir si se reutiliza una marca o se crea una (§13.1). Una marca nueva lleva identidad completa (§13.2), un kit descargable desde el panel y tareas del Dueño con campos para `page_id`/`pixel_id`. Criterios: 1 marca creada con su kit, tareas verificables y la regla aplicada y registrada en `decisions`.

## Fuentes verificadas

- opentype.js 2.0.0 (MIT), @resvg/resvg-js 2.6.2 (MPL-2.0), fflate 0.8.4 (MIT) y @fontsource 5.x con Montserrat, Lora e Inter (OFL): probados localmente con tests del paquete `@autonoma/brand-kit`.
  - opentype.js 2.0 no soporta algunos lookups GSUB de Inter y Lora (falla con `substitutionType 62`). Por eso el texto se compone glifo por glifo, con kerning, sin ligaduras.
  - opentype.js 2.0 no lee WOFF2: se usan los WOFF de @fontsource.
- **No verificado** (la red del entorno bloquea esos sitios):
  - Las medidas actuales de la portada de Facebook. Se genera 1920×1080 con el contenido centrado, para que un recorte no lo corte.
  - Que la API de Meta no permita crear Páginas de Facebook. Lo dice el PROMPT_MAESTRO (§10.4.5), pero en `docs/integrations/meta.md` sigue «a confirmar». Da igual para esta etapa: la Página la crea el Dueño, que es el camino seguro en cualquier caso.
  - El chequeo de dominio por RDAP (rdap.org, data.iana.org). No hace falta: la marca arranca en un subdominio (decisión 4).

## Decisiones

1. **La regla 13.1 se decide en código.**
   - `decideBrand` (en `@autonoma/brand-kit`) recibe la evaluación del agente y devuelve `reuse` o `create` con su razón:
     - por cada marca activa: si encaja (`fits`), su puntaje de 0 a 10 y el motivo;
     - los productos proyectados en el nicho;
     - si la audiencia es claramente distinta.
   - Se reutiliza si alguna marca encaja. Si no encaja ninguna, se crea sólo cuando se proyectan 3 o más productos o la audiencia es distinta, y además hay lugar bajo `max_active_brands` (default 4, `defaults.yaml`).
   - Si no corresponde crear, se reutiliza la marca más cercana.
   - `brand_propose` exige que el agente evalúe **cada** marca activa: no puede omitir una para forzar una marca nueva.
   - La decisión se guarda en `decisions` (`brand_reused` o `brand_created`) junto con las entradas que la produjeron.
2. **La identidad la propone el modelo; el sistema la valida.**
   - `BrandIdentity` (zod) define la estructura: nombre, slug, promesa, paleta de 8 tokens, tipografías, radio, isotipo, estilo de foto, voz, y los usos permitidos y prohibidos.
   - La paleta tiene que pasar contraste WCAG AA:
     - texto sobre fondo, 4,5:1 o más;
     - fondo sobre `primary`, 4,5:1 o más;
     - `primary` y `accent` sobre fondo, 3:1 o más.
   - El nombre y la promesa no pueden usar las palabras prohibidas de la propia voz.
   - El slug y el nombre son únicos.
   - §13.2 pide 3 a 5 nombres candidatos. El agente los considera, pero manda uno solo. Si choca con otro, el sistema lo rechaza y el agente propone otro.
3. **El kit se genera en ops-api, sin navegador.**
   - El logo es SVG generado por código: un wordmark trazado como curvas, para que no dependa de fuentes instaladas, más un isotipo geométrico. Hay 6 formas de isotipo y las iniciales.
   - Se generan versiones clara y oscura, favicon, apple-touch-icon, perfil de 1080 y portada.
   - Los PNG se rasterizan con resvg.
   - Se incluye una guía de marca en HTML sin scripts y `identidad.json`.
   - Todo va en un ZIP de 14 archivos en el bucket **privado** `brands` (`b/<id>/v1/<slug>-kit.zip`), registrado en `assets`. El panel lo descarga con una URL firmada de 600 s.
   - No se usan modelos de imagen: §13.2 los deja como opcionales.
4. **Dominio: el de la tienda Shopify, sin comprar otro (pedido del Dueño, 2026-12-09).**
   - Las marcas arrancan en `<slug>.dumoshop.com`: §13.2 ya lo permite («subdominio de un dominio de la casa»). Por eso `subdomain = slug`.
   - `HOUSE_DOMAIN` viene de la variable `vars.HOUSE_DOMAIN` de GitHub; si no está, vale `dumoshop.com`.
   - Los registros DNS los carga el Dueño a mano, donde hoy administra `dumoshop.com`, sin tocar los registros existentes de Shopify. No se usa Cloudflare.
   - La tarea de DNS de cada marca se abre en la Etapa 6, cuando Vercel indique el registro exacto (§14.1).
   - El dominio propio de una marca queda para cuando valide un producto (§13.2).
5. **Tareas del Dueño con campos.**
   - Al crear una marca se abren 3 `human_tasks`: Página de Facebook, píxel (conjunto de datos) e Instagram (opcional).
   - Cada tarea trae pasos concretos y campos validados con regex (`fields`): `meta_page_id`, `meta_pixel_id` e `instagram_user_id`.
   - La `dedupe_key` (`brand:<id>:<tarea>`) evita abrir la misma tarea dos veces.
   - En el panel, `/marcas` muestra las tareas abiertas, con formularios protegidos por Basic auth y control de `Origin`.
   - Al cargar los datos, se guardan en `brands`, la tarea pasa a `done` y queda registrado en `audit_log`.
   - Con Página y píxel cargados, la marca pasa de `pending_owner_assets` a `active`.
6. **Pipeline.**
   - El paso `brand` (agente `brand-designer`, con Sonnet y un tope de USD 1,5 por sesión) corre en paralelo con el índice y la redacción, desde que el producto está `approved` hasta `fact_checked`.
   - El diseño del producto (render) espera a que haya marca, para que el PDF salga con el nombre y los colores de la marca.
7. **ARCA descartado** (pedido del Dueño, 2026-12-09): el sistema no factura electrónicamente. Se sacaron las variables `ARCA_*` de `.env.example`. La Etapa 7 sale sin esa integración.

## Consecuencias

- Una marca nueva no puede vender (Etapas 6 y 9) hasta que el Dueño cargue la Página y el píxel. El panel muestra exactamente qué falta.
- Si opentype.js agrega soporte completo de GSUB, se pueden sumar ligaduras. Hoy el texto se compone sin ellas.
- Pendiente de verificar con red: las medidas de la portada de Facebook. Si cambian, se ajusta `COVER` en `packages/brand-kit/src/kit.ts`.

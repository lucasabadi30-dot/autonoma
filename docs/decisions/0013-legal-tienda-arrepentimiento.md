# ADR-0013 — Textos legales de la tienda y botón de arrepentimiento

- **Fecha**: 2026-12-10
- **Estado**: aceptado (textos en BORRADOR hasta revisión de abogado — OWNER_TODO M)

## Contexto

La venta pasa por la tienda Shopify única (ADR-0012). La Res. SCI 424/2020 (texto leído 2026-12-10 en argentina.gob.ar, norma 342869) exige:
- un link «BOTÓN DE ARREPENTIMIENTO» de acceso fácil y directo desde la página de inicio, destacado (art. 2);
- sin registración previa ni otro trámite (art. 2);
- informar el código de identificación del arrepentimiento dentro de las 24 h y por el mismo medio (art. 1).

El plazo de arrepentimiento es de 10 días corridos (Ley 24.240 art. 34; CCyC art. 1110). La Ley 25.326 exige el aviso de derecho de acceso y de la AAIP como órgano de control.

## Decisión

1. **Formulario propio en ops-api** (`GET/POST /arrepentimiento`): email obligatorio, pedido y comentario opcionales, sin login y con un honeypot anti-bots. Guarda en `regret_requests` y **muestra el código `ARR-XXXX-XXXX` en la misma pantalla** (mismo medio, al instante). Si hay Resend, también lo manda por email al cliente y avisa al Dueño.
2. **El dinero no lo mueve el sistema**: el Dueño reembolsa desde Shopify (OWNER_TODO N).
3. **Textos legales generados por código** (`packages/product-build/src/legal.ts`) y cargados por la Admin API:
   - `shopPolicyUpdate` para Términos, Reembolsos, Privacidad, Entrega y Contacto;
   - `pageCreate`/`pageUpdate` para la página `boton-de-arrepentimiento`;
   - `menuUpdate` agrega al menú `footer` un link directo al formulario. El footer está en todas las páginas, incluida la de inicio.

   El worker los sincroniza antes del primer listado de cada proceso, y bajo demanda con la tarea `shop-legal-sync`. Si falla, el producto no se publica, para no vender sin textos legales.
4. **Datos del vendedor**:
   - nombre de tienda, email público y domicilio en `defaults.yaml` (`seller`);
   - nombre legal y CUIT sólo por env (`SELLER_LEGAL_NAME`/`SELLER_CUIT`), nunca en el repo.

## Consecuencias

- La app de Shopify necesita además `write_legal_policies`, `write_online_store_pages` y `write_online_store_navigation`.
- El link del footer apunta al dominio de Railway: funciona, pero conviene un subdominio propio más adelante.
- Exclusión del art. 1116 CCyC para descargables: **no se usa**. Se honra el arrepentimiento siempre (tickets bajos, menos riesgo).

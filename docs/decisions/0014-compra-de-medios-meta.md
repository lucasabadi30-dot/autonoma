# ADR-0014 — Compra de medios en Meta, acotada por el gobernador

- **Fecha**: 2026-12-10
- **Estado**: aceptado

## Contexto

El Dueño delegó todo: «quiero que vos hagas, publiques y vendas» (2026-12-10). El tope es **USD 20/día**.

La cuenta publicitaria es act_1086802057735807 «Dumo shop», en USD, activa y con medio de pago. Su verificación de identidad está en curso: hasta que se apruebe, crear anuncios puede fallar.

No hay créditos de generación de imágenes (Etapa 8 pendiente de proveedores).

## Decisión

1. **Gobernador puro** (`packages/governor`). Reglas §11.2/§11.3 en centavos de la moneda de la cuenta:
   - kill switch;
   - Σ presupuestos diarios activos ≤ tope diario; si el pedido no entra, se achica al espacio que queda o se deniega;
   - proyección mensual;
   - campañas nuevas por día y tests simultáneos;
   - +30% de aumento cada 24 h;
   - tope de test por producto (3× CPA de equilibrio, se extiende a 6× con CPA ≤ 1,5×);
   - aprobación del Dueño sobre el 20% del tope mensual;
   - cortes: anuncio con 1,5× CPA sin ventas, conjunto con 2×, producto con 2,5× sin ventas o con el tope agotado.

   Cada decisión queda en `governor_decisions`.
2. **Config** `ads` en `defaults.yaml`:
   - `daily_cap_usd: 20`, `monthly_cap_usd: 600`, `campaign_daily_budget_usd: 10`;
   - `ars_per_usd: 1700`, conservador: un tipo de cambio más bajo da un CPA de equilibrio más bajo y cortes más tempranos;
   - comisiones reales: MP 4,39% + IVA, Shopify 2%, IIBB 3%.

   El CPA de equilibrio queda en ≈ USD 8,7.
3. **Creatividades sin IA**:
   - 3 ángulos (promesa, qué incluye, para quién), construidos sólo con el outline aprobado y pasados por el guard de afirmaciones inventadas;
   - plantillas HTML→PNG 1080×1080 y 1080×1920 con los colores de la marca;
   - quedan en `creatives` con compliance `pass`;
   - la Etapa 8 (imágenes/video con IA) las reemplaza o complementa cuando haya créditos.
4. **`meta-launch-test`**:
   - gobernador, después campaña CBO OUTCOME_SALES **en PAUSED**: un conjunto AR amplio (Advantage+ audience, píxel PURCHASE) y 1 anuncio por ángulo;
   - lectura de verificación (estado y presupuesto);
   - gates: página 200, armado verificado, anuncios creados, compliance, cuenta activa, píxel;
   - gobernador otra vez, después ACTIVE y lectura de verificación.

   Se dispara después de publicar en Shopify y, además, cada 2 h para el siguiente producto publicado sin campaña.
5. **`governor-watch`** cada hora:
   - sincroniza insights de 7 días;
   - si la cuenta no está activa, activa el kill switch;
   - con el kill switch activo, pausa todo y lo verifica;
   - aplica los cortes automáticos.
6. **Errores de Meta clasificados** (throttled, verification, permission, invalid, transient): no hay reintentos en loop. Un error deja una alerta y manda un email al Dueño como máximo una vez cada 24 h. El sistema vuelve a probar solo en el ciclo siguiente.
7. La campaña ajena «CBO testeo cepillo 9 en 1» no se toca: AUTÓNOMA sólo opera campañas propias (`AUT | …`, `template = test_static_v1`).

## Consecuencias

- Sin límite de gasto de cuenta en Meta: el tope lo pone el código. Recomendado (opcional), un límite de cuenta como red extra.
- El tipo de cambio es manual (`ars_per_usd`): revisarlo si el dólar tarjeta se mueve mucho.

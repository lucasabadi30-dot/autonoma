# Vercel (storefront, dashboard, dominios)

- **Estado**: ✅ VERIFICADO — 2026-12-08
- **Doc oficial**: https://vercel.com/docs
- **Se necesita a partir de la Etapa**: 1
- **Regla**: nada de esta ficha se usa para codear hasta que tenga versión, endpoints, permisos, límites y fecha de verificación completos (regla 0.2.2).

## Supuestos del PROMPT_MAESTRO a confirmar

- [ ] Plan Pro, API de dominios para agregar subdominios por marca, límites de dominios por proyecto.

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

## Verificado 2026-12-08

- Planes Hobby / **Pro** (USD 20 de uso incluido, colaboración en equipo) / Enterprise. Hobby es no comercial → **Pro** obligatorio.
- **Dominios por proyecto**: Hobby 50; Pro "ilimitado" (límite blando 100.000). ✅ multimarca por dominio en un proyecto.
- API: `POST /v10/projects/{idOrName}/domains` ("Add a domain to a project") para alta de subdominios por marca.

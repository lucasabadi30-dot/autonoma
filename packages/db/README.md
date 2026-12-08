# @autonoma/db

Esquema Drizzle (fuente de verdad de tipos), migraciones SQL versionadas y reversibles, seeds.

- `src/schema/*` — tablas de PROMPT_MAESTRO §6 (+ `payments.provider_order_id`, ADR-0003 M5).
- `migrations/NNNN_nombre.up.sql` + `.down.sql` — lo que se aplica. Cada una corre en su transacción, con lock consultivo y checksum (editar una migración aplicada es error: se crea una nueva).
- Flujo para cambiar el esquema: editar `src/schema`, correr `DRIZZLE_OUT=<dir temporal> pnpm exec drizzle-kit generate` para obtener el DDL, copiarlo a una migración nueva y escribir su `down` a mano. El test `migrations.test.ts` falla si tablas/columnas de la DB no coinciden con el esquema Drizzle.
- RLS habilitado en todas las tablas sin políticas: sólo el dueño de las tablas y `service_role` (BYPASSRLS) acceden. Las políticas de lectura del Dueño para el panel llegan en la Etapa 11. Las vistas materializadas no admiten RLS: se revocan a `anon`/`authenticated`.
- Vistas `v_*`: en la Etapa 1 sólo definen el contrato de columnas; las fórmulas reales (§16.1) llegan en la Etapa 11.

## Comandos

```bash
pnpm --filter @autonoma/db build
DATABASE_URL=postgres://... pnpm --filter @autonoma/db db:migrate      # up
DATABASE_URL=postgres://... pnpm --filter @autonoma/db db:rollback     # down 1
DATABASE_URL=postgres://... pnpm --filter @autonoma/db db:seed
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres pnpm --filter @autonoma/db test
```

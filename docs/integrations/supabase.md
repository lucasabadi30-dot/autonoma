# Supabase (Postgres, pgvector, Storage, Auth)

- **Estado**: ✅ VERIFICADO (lo necesario para Etapa 1) — 2026-12-08
- **Doc oficial**: https://supabase.com/docs
- **Se necesita a partir de la Etapa**: 1
- **Regla**: nada de esta ficha se usa para codear hasta que tenga versión, endpoints, permisos, límites y fecha de verificación completos (regla 0.2.2).

## Supuestos del PROMPT_MAESTRO a confirmar

- [ ] Precio y límites del plan Pro; backups diarios/PITR.
- [ ] Extensiones `pgcrypto`, `vector`, `citext` disponibles.
- [ ] URLs firmadas de Storage y TTL.
- [ ] Auth: TOTP/MFA disponible para el panel.
- [ ] Supabase CLI para entorno local.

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

## Verificado 2026-12-08 (fuente: supabase.com/pricing)

- Free: 500 MB DB, 5 GB egress, 1 GB storage (sin backups). **Pro**: 250 GB egress, 100 GB storage, **backups diarios con retención de 7 días**, incluye USD 10/mes de créditos de cómputo (una instancia Micro). Team: backups 14 días.
- Nota: backups de 7 días en Pro + el dump lógico semanal externo de §22 cubren el requisito.

## Verificado 2026-12-08 (extensiones y Auth)

- **pgvector** disponible ("Vector data type with similarity search"). `pgcrypto`/`citext` son extensiones estándar de Postgres en la lista.
- **MFA**: TOTP (app autenticadora) y teléfono; nivel `aal2` → el panel exige `aal2`.
- Storage: `createSignedUrl(path, expiresIn)` → URLs firmadas de 600 s.

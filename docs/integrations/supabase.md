# Supabase (Postgres, pgvector, Storage, Auth)

- **Estado**: ✅ VERIFICADO (lo necesario para Etapa 1) — 2026-12-08
- **Doc oficial**: https://supabase.com/docs
- **Se necesita a partir de la Etapa**: 1
- **Regla**: nada de esta ficha se usa para codear hasta que tenga versión, endpoints, permisos, límites y fecha de verificación completos (regla 0.2.2).

## Supuestos del PROMPT_MAESTRO a confirmar

- [ ] Precio y límites del plan Pro; backups diarios/PITR.
- [ ] Extensiones `pgcrypto`, `vector`, `citext` disponibles.
- [x] URLs firmadas de Storage y TTL (verificado 2026-12-09).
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

## Verificado 2026-12-09 (Storage y API keys, Etapa 4)

Fuentes: supabase.com/docs/guides/api/api-keys, /reference/javascript/storage-from-upload, /storage-from-createsignedurl, /guides/storage/uploads/file-limits y el código de `storage-js` (supabase-js 2.120.0, última release 2026-11-30).

- **Claves**: la *secret key* (`sb_secret_…`, no es JWT) reemplaza a `service_role`; se crea en Settings → API Keys. Va en el header `apikey`. Las claves legacy se deprecan a comienzos de 2027. Una secret key enviada desde un navegador recibe 401.
- **Upload**: `POST /storage/v1/object/{bucket}/{path}` (supabase-js `upload(path, data, { contentType, upsert, cacheControl })`, `x-upsert` en POST).
- **URL firmada**: `POST /storage/v1/object/sign/{bucket}/{path}` con `{ expiresIn }`; el SDK devuelve `signedUrl` absoluta.
- **Bucket privado**: `createBucket(id, { public: false, fileSizeLimit, allowedMimeTypes })`.
- **Límite de archivo**: Free 50 MB (global, configurable hacia abajo); Pro 500 GB.
- Uso: `@autonoma/integration-storage` (`SupabaseAssetStore`, bucket privado `products`). La URL del proyecto se deriva de `DATABASE_URL` (`postgres.<ref>` del pooler o `db.<ref>.supabase.co`).

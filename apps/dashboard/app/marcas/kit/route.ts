import { createSql } from '@autonoma/db/client';
import { assetStoreFromEnv } from '@autonoma/integration-storage';
import { checkAccess } from '../../../src/opportunities';

export const dynamic = 'force-dynamic';

const text = (body: string, status: number, extra: Record<string, string> = {}) =>
  new Response(body, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...extra },
  });

/** Redirects to a short-lived signed URL of the brand kit ZIP (§10.2: 600 s). */
export async function GET(req: Request): Promise<Response> {
  const access = checkAccess(req.headers.get('authorization'), process.env.DASHBOARD_PASSWORD);
  if (access === 'not_configured') return text('Panel sin contraseña configurada.', 503);
  if (access === 'unauthorized')
    return text('Acceso restringido.', 401, {
      'www-authenticate': 'Basic realm="AUTONOMA", charset="UTF-8"',
    });
  const brand = new URL(req.url).searchParams.get('brand') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(brand)) return text('Marca inválida.', 400);
  const store = assetStoreFromEnv(process.env);
  if (!process.env.DATABASE_URL || !store) return text('Almacenamiento sin configurar.', 503);
  const sql = createSql(process.env.DATABASE_URL);
  try {
    const [a] = await sql<{ storage_bucket: string; storage_path: string }[]>`
      select a.storage_bucket, a.storage_path from brands b join assets a on a.id = b.kit_asset_id
      where b.id = ${brand}`;
    if (!a) return text('Esta marca no tiene kit guardado.', 404);
    const url = await store.signedUrl(a.storage_bucket, a.storage_path, 600);
    return new Response(null, {
      status: 302,
      headers: { location: url, 'cache-control': 'no-store' },
    });
  } finally {
    await sql.end();
  }
}

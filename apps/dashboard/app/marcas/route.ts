import { createSql } from '@autonoma/db/client';
import { newId } from '@autonoma/shared';
import { checkAccess } from '../../src/opportunities';
import {
  FIELD_COLUMNS,
  renderBrandsPage,
  sameOrigin,
  validateSubmission,
  type BrandRow,
  type FieldKey,
  type TaskRow,
} from '../../src/brands';

export const dynamic = 'force-dynamic';

const html = (body: string, status: number, extra: Record<string, string> = {}) =>
  new Response(body, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex',
      'x-frame-options': 'DENY',
      ...extra,
    },
  });

function guard(req: Request): Response | null {
  const access = checkAccess(req.headers.get('authorization'), process.env.DASHBOARD_PASSWORD);
  if (access === 'not_configured') return html('Panel sin contraseña configurada.', 503);
  if (access === 'unauthorized')
    return html('Acceso restringido.', 401, {
      'www-authenticate': 'Basic realm="AUTONOMA", charset="UTF-8"',
    });
  if (!process.env.DATABASE_URL) return html('Panel sin base de datos configurada.', 503);
  return null;
}

type Sql = ReturnType<typeof createSql>;

async function page(sql: Sql, flash: Parameters<typeof renderBrandsPage>[3], status = 200) {
  const [brands, tasks] = await Promise.all([
    sql<BrandRow[]>`
      select b.id, b.slug, b.name, b.status, b.subdomain, b.identity, b.meta_page_id, b.meta_pixel_id,
             b.instagram_user_id, b.kit_asset_id is not null as has_kit, n.name as niche,
             (select count(*)::int from products p where p.brand_id = b.id) as products
      from brands b left join niches n on n.id = b.niche_id
      where b.status <> 'retired' order by b.created_at`,
    sql<TaskRow[]>`
      select id, blocking_entity_id as brand_id, kind, title, instructions_md, status, fields, values
      from human_tasks where blocking_entity_type = 'brand' and status <> 'dismissed'
      order by created_at`,
  ]);
  return html(renderBrandsPage(brands, tasks, process.env.HOUSE_DOMAIN ?? null, flash), status);
}

export async function GET(req: Request): Promise<Response> {
  const denied = guard(req);
  if (denied) return denied;
  const sql = createSql(process.env.DATABASE_URL!);
  try {
    return await page(sql, null);
  } finally {
    await sql.end();
  }
}

/** The owner finished a brand task: store the IDs on the brand and close the task. */
export async function POST(req: Request): Promise<Response> {
  const denied = guard(req);
  if (denied) return denied;
  if (!sameOrigin(req.headers.get('origin'), req.url)) return html('Origen no permitido.', 403);
  const form = await req.formData();
  const taskId = form.get('task_id');
  const sql = createSql(process.env.DATABASE_URL!);
  try {
    if (typeof taskId !== 'string' || !/^[0-9a-f-]{36}$/.test(taskId))
      return await page(sql, { kind: 'error', text: 'Tarea inválida.' }, 400);
    const [task] = await sql<TaskRow[]>`
      select id, blocking_entity_id as brand_id, kind, title, instructions_md, status, fields, values
      from human_tasks where id = ${taskId} and blocking_entity_type = 'brand'`;
    if (!task) return await page(sql, { kind: 'error', text: 'Tarea inexistente.' }, 404);
    if (task.status !== 'open')
      return await page(sql, { kind: 'ok', text: `«${task.title}» ya estaba hecha.` });
    const sub = validateSubmission(task.fields, form);
    if (!sub.ok) return await page(sql, { kind: 'error', text: sub.error }, 400);
    await sql.begin(async (tx) => {
      for (const [key, value] of Object.entries(sub.values) as [FieldKey, string][])
        await tx`update brands set ${tx({ [FIELD_COLUMNS[key]]: value })}, updated_at = now()
                 where id = ${task.brand_id}`;
      await tx`update human_tasks set status = 'done', done_at = now(), values = ${tx.json(sub.values)},
                 done_note = 'cargado desde el panel', updated_at = now()
               where id = ${task.id} and status = 'open'`;
      // Page and pixel in: the brand can sell (storefront and ads still check their own needs).
      await tx`update brands set status = 'active', updated_at = now()
               where id = ${task.brand_id} and status = 'pending_owner_assets'
                 and meta_page_id is not null and meta_pixel_id is not null`;
      await tx`insert into audit_log (id, actor, action, target_type, target_id, input, status, correlation_id)
               values (${newId()}, 'owner', 'human_task_done', 'human_task', ${task.id},
                       ${tx.json({ kind: task.kind, brand_id: task.brand_id, fields: Object.keys(sub.values) })},
                       'ok', ${`dashboard-${newId()}`})`;
    });
    return await page(sql, { kind: 'ok', text: `Listo: «${task.title}».` });
  } finally {
    await sql.end();
  }
}

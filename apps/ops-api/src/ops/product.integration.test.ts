import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pino from 'pino';
import { loadConfig } from '@autonoma/config';
import { createTestDatabase, type TestDatabase } from '@autonoma/db/testing';
import type { VerifyResult } from '@autonoma/integration-research';
import { newId } from '@autonoma/shared';
import { dispatch } from './dispatcher.js';
import type { ToolServices } from './services.js';
import { toolMap } from './tools/index.js';
import type { ToolContext, ToolOutcome } from './types.js';

const run = process.env.TEST_DATABASE_URL ? describe : describe.skip;

const fakeVerify = async (
  items: readonly { url: string; title: string }[],
): Promise<VerifyResult[]> =>
  items.map(({ url }) => {
    const ok = new URL(url).pathname.startsWith('/ok');
    return {
      url,
      status: ok ? 'verified' : 'title_mismatch',
      httpStatus: 200,
      fetchedTitle: ok ? null : 'Otra cosa',
      finalUrl: url,
      contentHash: null,
      detail: null,
    };
  });

/** n distinct-ish Spanish words, deterministic, no 5-gram shared with the source excerpts. */
const text = (n: number, seed = 0): string =>
  Array.from({ length: n }, (_, i) => `palabra${(i * 7 + seed) % 997}`).join(' ');

run('product tools (real Postgres)', () => {
  let db: TestDatabase;
  const cfg = loadConfig();
  const services: ToolServices = {
    scoring: cfg.scoring,
    product: cfg.product,
    verifySources: fakeVerify,
    trends: { name: 'none', available: false, reason: 'x' },
    adIntel: { meta_ad_library_api: { available: false, reason: 'x' } },
    mercadolibre: async () => [],
  };
  const tools = toolMap();
  const scopesOf = (agent: string) => [
    ...cfg.agents.agents[agent]!.ops_tools,
    cfg.agents.agents[agent]!.submit_tool,
  ];
  const ctx = (agent: string): ToolContext => ({
    sql: db.sql,
    caller: { agent, tokenId: '00000000-0000-7000-8000-000000000000', scopes: scopesOf(agent) },
    correlationId: `corr-${newId()}`,
    log: pino({ level: 'silent' }),
    now: () => new Date(),
    services,
  });
  const call = (agent: string, tool: string, input: Record<string, unknown>) =>
    dispatch(tools, ctx(agent), tool, { idempotency_key: `k-${newId()}`, ...input });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data = (o: ToolOutcome): any => {
    if (!o.ok) throw new Error(`${o.tool}: ${o.error.code} ${o.error.message}`);
    return o.data;
  };
  const err = (o: ToolOutcome): string => {
    if (o.ok) throw new Error(`${o.tool} unexpectedly succeeded`);
    return o.error.message;
  };

  const productId = newId();
  const src = { a: newId(), b: newId(), mismatch: newId() };
  const EXCERPT =
    'los precios de los alimentos subieron mucho durante el último año en todo el país';

  const outline = (sources: string[] = [src.a]) => ({
    name: 'Presupuesto familiar',
    slug: 'presupuesto-familiar',
    promise: 'Ordenar los gastos del hogar y llegar a fin de mes con un método simple.',
    avatar: 'Familias de AMBA con ingresos en pesos que quieren ordenar sus gastos.',
    not_for: ['Quien busca asesoramiento de inversión'],
    style: 'clasico',
    components: [
      {
        key: 'ebook',
        kind: 'ebook',
        offer: 'main',
        title: 'Presupuesto familiar sin vueltas',
        value_note: 'El método completo paso a paso con ejemplos en pesos.',
        chapters: Array.from({ length: 10 }, (_, i) => ({
          title: `Capítulo ${i + 1}`,
          objective: 'Aplicar el paso del método en tu casa.',
          sections: [
            {
              title: 'Paso',
              brief: 'Explicar el paso con un ejemplo de una familia de cuatro.',
              target_words: 1100,
              source_ids: sources,
            },
          ],
        })),
      },
      {
        key: 'planilla',
        kind: 'spreadsheet',
        offer: 'bump',
        title: 'Planilla de gastos',
        value_note: 'Calcula totales por categoría automáticamente.',
        sheet: {
          title: 'Gastos del mes',
          instructions: ['Cargá cada gasto.'],
          tables: [
            {
              name: 'Gastos',
              title: 'Gastos',
              rows: 31,
              columns: [
                { key: 'item', header: 'Ítem', type: 'text' },
                { key: 'monto', header: 'Monto', type: 'currency_ars' },
              ],
              totals: [{ key: 'monto', fn: 'SUM' }],
            },
          ],
        },
      },
    ],
    bump_pitch: 'Sumá la planilla que suma sola tus gastos del mes.',
  });

  beforeAll(async () => {
    db = await createTestDatabase();
    await db.sql`insert into kill_switch (id, engaged) values (1, false)`;
    await db.sql`
      insert into sources (id, url, title, reliability, excerpt, verify_status, verified_at, retrieved_at) values
        (${src.a}, 'https://example.com/ok-a', 'Inflación', 'official', ${EXCERPT}, 'verified', now(), now()),
        (${src.b}, 'https://example.com/ok-b', 'Canasta', 'reputable', null, 'verified', now(), now()),
        (${src.mismatch}, 'https://example.com/bad-c', 'Inventada', 'unknown', null, 'title_mismatch', now(), now())`;
    await db.sql`
      insert into products (id, slug, name, promise, audience, status, risk_flags, source_ids)
      values (${productId}, 'draft', 'Borrador', 'pendiente', '{}'::jsonb, 'planning', '{personal_finance}',
              ${[src.a, src.b, src.mismatch]})`;
  });
  afterAll(async () => {
    await db?.drop();
  });

  it('brief lists only verified sources and the disclaimers required by the risk flags', async () => {
    const b = data(await call('product-architect', 'product_get_brief', { product_id: productId }));
    expect(b.sources.map((s: { id: string }) => s.id).sort()).toEqual([src.a, src.b].sort());
    expect(b.rules.required_disclaimers).toHaveLength(2);
    expect(b.rules.required_disclaimers[1]).toMatch(/finanzas personales/);
  });

  it('architect: rejects foreign sources and thin ebooks, then saves the outline', async () => {
    expect(
      err(
        await call('product-architect', 'product_set_outline', {
          product_id: productId,
          outline: outline([newId()]),
        }),
      ),
    ).toMatch(/not in this product's verified sources/);
    const thin = outline();
    thin.components[0]!.chapters = thin.components[0]!.chapters!.slice(0, 3);
    expect(
      err(
        await call('product-architect', 'product_set_outline', {
          product_id: productId,
          outline: thin,
        }),
      ),
    ).toMatch(/below 40/);
    const out = data(
      await call('product-architect', 'product_set_outline', {
        product_id: productId,
        outline: outline(),
      }),
    );
    expect(out.section_keys).toHaveLength(10);
    expect(out.section_keys[0]).toBe('ebook/c01-s01');
    // Re-saving before writing replaces it.
    data(
      await call('product-architect', 'product_set_outline', {
        product_id: productId,
        outline: outline([src.a, src.b]),
      }),
    );
    const [n] = await db.sql<
      { n: number }[]
    >`select count(*)::int as n from product_components where product_id = ${productId}`;
    expect(n!.n).toBe(2);
    data(
      await call('product-architect', 'product_architect_submit_result', {
        product_id: productId,
        summary_md: 'Índice de 10 capítulos y planilla de bono.',
      }),
    );
  });

  it('writer is scoped: it cannot change the outline', async () => {
    const o = await call('content-writer', 'product_set_outline', {
      product_id: productId,
      outline: outline(),
    });
    expect(o.ok).toBe(false);
    if (!o.ok) expect(o.error.code).toBe('forbidden');
  });

  it('writer: enforces length, sources, quotes, originality, no invented claims and Markdown only', async () => {
    const w = (markdown: string) =>
      call('content-writer', 'product_write_section', {
        product_id: productId,
        section_key: 'ebook/c01-s01',
        markdown,
      });
    expect(err(await w(text(300)))).toMatch(/expected 660–1650/);
    expect(err(await w(`${text(900)} [[SRC:${src.mismatch}]]`))).toMatch(
      /not this product's verified sources/,
    );
    expect(err(await w(`${text(900)} “${text(30, 5)}”`))).toMatch(/quotes longer than 25/);
    expect(err(await w(`${text(860)} ${EXCERPT}`))).toMatch(/repeats source excerpts/);
    expect(err(await w(`${text(900)} <script>x</script>`))).toMatch(/HTML tags/);
    expect(
      err(
        await w(
          `${text(900)}. Soy contadora matriculada y más de 5.000 familias ya usan esta guía.`,
        ),
      ),
    ).toMatch(/invented social proof.*credencial.*cifras de ventas/);
    const ok = data(
      await w(`${text(900)} dato [[CHECK]] [[SRC:${src.a}]] y otro [[CHECK: precio]]`),
    );
    expect(ok).toMatchObject({
      section_key: 'ebook/c01-s01',
      check_markers: 2,
      cited_sources: 1,
      revision: 1,
    });
    expect(
      err(
        await call('product-architect', 'product_set_outline', {
          product_id: productId,
          outline: outline(),
        }),
      ),
    ).toMatch(/already written/);
    expect(
      err(
        await call('content-writer', 'content_writer_submit_result', {
          product_id: productId,
          section_keys: ['ebook/c01-s01', 'ebook/c02-s01'],
          summary_md: 'Escribí las secciones del capítulo 1 y 2.',
        }),
      ),
    ).toMatch(/ebook\/c02-s01/);
    data(
      await call('content-writer', 'content_writer_submit_result', {
        product_id: productId,
        section_keys: ['ebook/c01-s01'],
        summary_md: 'Escribí la sección 1 del capítulo 1.',
      }),
    );
  });

  it('fact-checker: every marker resolved with sources; new sources verified before use', async () => {
    const fr = (input: Record<string, unknown>) =>
      call('fact-checker', 'product_fact_report', {
        product_id: productId,
        section_key: 'ebook/c01-s01',
        ...input,
      });
    const claims = [
      { claim: 'Dato de inflación', verdict: 'supported', source_ids: [src.a] },
      { claim: 'Precio de la canasta', verdict: 'removed' },
    ];
    expect(err(await fr({ claims, revised_markdown: `${text(900)} [[CHECK]]` }))).toMatch(
      /still has \[\[CHECK\]\]/,
    );
    expect(err(await fr({ claims: claims.slice(0, 1), revised_markdown: text(900) }))).toMatch(
      /2 \[\[CHECK\]\] markers/,
    );
    expect(
      err(
        await fr({
          claims: [{ claim: 'Sin fuente', verdict: 'supported' }, claims[1]],
          revised_markdown: text(900),
        }),
      ),
    ).toMatch(/has no source_ids/);
    // New source: /ok verified (citable), /bad rejected.
    const res = await fr({
      claims: [claims[0], { claim: 'Precio de la canasta', verdict: 'removed' }],
      revised_markdown: `${text(900)} [[SRC:${src.a}]]`,
      new_sources: [
        {
          url: 'https://example.com/ok-new',
          title: 'Nueva fuente oficial',
          reliability: 'official',
        },
        { url: 'https://example.com/bad-new', title: 'Fuente inventada' },
      ],
    });
    const d = data(res);
    expect(d.new_verified_sources).toHaveLength(1);
    expect(d.rejected_sources).toEqual([
      expect.objectContaining({ url: 'https://example.com/bad-new', status: 'title_mismatch' }),
    ]);
    const [p] = await db.sql<
      { source_ids: string[] }[]
    >`select source_ids from products where id = ${productId}`;
    expect(p!.source_ids).toContain(d.new_verified_sources[0]);
    const [s] = await db.sql<{ status: string; check_markers: number }[]>`
      select status, check_markers from product_sections where section_key = 'ebook/c01-s01'`;
    expect(s).toEqual({ status: 'fact_checked', check_markers: 0 });
    data(
      await call('fact-checker', 'fact_checker_submit_result', {
        product_id: productId,
        section_keys: ['ebook/c01-s01'],
        summary_md: 'Verifiqué la sección 1 del capítulo 1.',
      }),
    );
  });

  it('compliance: verdict rules and submit must match the saved verdict', async () => {
    const cr = (input: Record<string, unknown>) =>
      call('compliance-reviewer', 'product_compliance_report', {
        entity: 'product',
        product_id: productId,
        summary: 'Revisión del producto completo.',
        ...input,
      });
    expect(
      err(
        await cr({
          verdict: 'pass',
          issues: [{ severity: 'major', rule: 'regla', fix: 'cambiar' }],
        }),
      ),
    ).toMatch(/pass cannot/);
    expect(
      err(
        await cr({
          verdict: 'fix',
          issues: [{ severity: 'major', rule: 'regla', fix: 'cambiar' }],
        }),
      ),
    ).toMatch(/section_key/);
    expect(
      err(
        await cr({
          verdict: 'fix',
          issues: [
            { section_key: 'ebook/c09-s09', severity: 'major', rule: 'regla', fix: 'cambiar' },
          ],
        }),
      ),
    ).toMatch(/unknown section_keys/);
    const ok = data(
      await cr({
        verdict: 'fix',
        issues: [
          {
            section_key: 'ebook/c01-s01',
            severity: 'major',
            rule: '8.4-2 dato sin fuente',
            fix: 'Agregar fuente o quitar el dato.',
          },
        ],
      }),
    );
    expect(ok).toMatchObject({ verdict: 'fix', round: 1 });
    const [rep] = await db.sql<{ r: Record<string, number> }[]>`
      select compliance_report->'section_revisions' as r from products where id = ${productId}`;
    expect(rep!.r).toEqual({ 'ebook/c01-s01': 1 });
    expect(
      err(
        await call('compliance-reviewer', 'compliance_submit_result', {
          product_id: productId,
          verdict: 'pass',
          summary_md: 'Todo en orden con el producto.',
        }),
      ),
    ).toMatch(/saved verdict is fix/);
    data(
      await call('compliance-reviewer', 'compliance_submit_result', {
        product_id: productId,
        verdict: 'fix',
        summary_md: 'Hay que corregir una sección del capítulo 1.',
      }),
    );
  });

  it('compliance: revises the promise, the bump pitch and a generated spec, never the writer', async () => {
    const sheet = {
      title: 'Gastos del mes',
      instructions: ['Cargá cada gasto con su cantidad y precio.'],
      tables: [
        {
          name: 'Gastos',
          title: 'Gastos',
          rows: 31,
          columns: [
            { key: 'item', header: 'Ítem', type: 'text' },
            { key: 'cantidad', header: 'Cantidad', type: 'integer' },
            { key: 'precio', header: 'Precio', type: 'currency_ars' },
            { key: 'monto', header: 'Monto', type: 'currency_ars', formula: 'B{r}*C{r}' },
          ],
          totals: [{ key: 'monto', fn: 'SUM' }],
        },
      ],
    };
    const input = {
      product_id: productId,
      reason: 'La promesa decía más de lo que trae la planilla.',
      promise: 'Ordenar los gastos del hogar con una planilla que suma sola el mes.',
      bump_pitch: 'Sumá la planilla que calcula el monto de cada gasto y el total del mes.',
      components: [{ component_key: 'planilla', sheet }],
    };
    expect(err(await call('content-writer', 'product_revise_offer', input))).toMatch(
      /scope|not allowed|forbidden/i,
    );
    expect(
      err(
        await call('compliance-reviewer', 'product_revise_offer', {
          ...input,
          promise: 'Resultados garantizados: vas a ahorrar seguro con este método.',
        }),
      ),
    ).toMatch(/invented claims/);
    const r = data(await call('compliance-reviewer', 'product_revise_offer', input));
    expect(r).toMatchObject({ promise: input.promise, components: ['planilla'] });
    const [c] = await db.sql<{ spec: { tables: { columns: unknown[] }[]; value_note: string } }[]>`
      select spec from product_components where product_id = ${productId} and component_key = 'planilla'`;
    expect(c!.spec.tables[0]!.columns).toHaveLength(4);
    expect(c!.spec.value_note).toMatch(/totales/);
    const [p] = await db.sql<
      { promise: string }[]
    >`select promise from products where id = ${productId}`;
    expect(p!.promise).toBe(input.promise);
  });
});

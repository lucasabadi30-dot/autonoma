import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '@autonoma/config';
import { createTestDatabase, type TestDatabase } from '@autonoma/db/testing';
import { FsAssetStore } from '@autonoma/integration-storage';
import { inspectPdf } from '@autonoma/product-qa';
import { newId } from '@autonoma/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildProduct, editionLabel, recordBuild } from './index.js';

const hasSoffice = (() => {
  try {
    execFileSync('soffice', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();
const run =
  process.env.TEST_DATABASE_URL && (hasSoffice || process.env.CI) ? describe : describe.skip;

/** Distinct, readable filler (the repetition check is a warning; similarity must stay at 0). */
const paragraph = (seed: number, words: number): string =>
  Array.from({ length: words }, (_, i) => `término${(seed * 131 + i * 17) % 5003}`).join(' ');
const sectionText = (seed: number, src: string): string =>
  [
    `## Paso ${seed}`,
    paragraph(seed, 180),
    `Según el relevamiento oficial [[SRC:${src}]], conviene anotar los gastos fijos.`,
    '| Gasto | Monto (ARS) |\n| --- | --- |\n| Alquiler | 350000 |\n| Luz | 18000 |',
    paragraph(seed + 1000, 180),
    '- Revisá la factura.\n- Anotá el vencimiento.\n- Separá el monto.',
    paragraph(seed + 2000, 180),
    paragraph(seed + 3000, 180),
    paragraph(seed + 4000, 180),
  ].join('\n\n');

run('product build (real Postgres, Chromium, LibreOffice)', () => {
  let db: TestDatabase;
  let dir: string;
  const config = loadConfig();
  const productId = newId();
  const src = newId();
  const comp = { ebook: newId(), sheet: newId(), cal: newId() };

  beforeAll(async () => {
    db = await createTestDatabase();
    dir = await mkdtemp(join(tmpdir(), 'build-test-'));
    await db.sql`insert into sources (id, url, title, reliability, excerpt, verify_status, verified_at, retrieved_at)
                 values (${src}, 'https://example.com/indec', 'Canasta básica', 'official',
                         'la canasta básica total aumentó en el último mes', 'verified', now(), now())`;
    await db.sql`insert into products (id, slug, name, promise, audience, status, style, risk_flags, source_ids, outline)
                 values (${productId}, 'presupuesto', 'Presupuesto familiar', 'Ordenar los gastos del mes', '{}', 'qa',
                         'clasico', '{personal_finance}', ${[src]},
                         '{"min_useful_pages": 20, "pages_justification": "prueba"}'::jsonb)`;
    await db.sql`insert into product_components (id, product_id, kind, title, sort_order, spec, component_key, offer_role) values
      (${comp.ebook}, ${productId}, 'ebook', 'Presupuesto familiar sin vueltas', 0, '{"subtitle":"Guía práctica","value_note":"x"}', 'ebook', 'main'),
      (${comp.sheet}, ${productId}, 'spreadsheet', 'Planilla de gastos', 1, ${db.sql.json({
        title: 'Control de gastos del mes',
        instructions: ['Cargá cada gasto en una fila.'],
        tables: [
          {
            name: 'Gastos',
            title: 'Gastos del mes',
            columns: [
              { key: 'item', header: 'Ítem', type: 'text' },
              { key: 'qty', header: 'Cantidad', type: 'integer' },
              { key: 'price', header: 'Precio', type: 'currency_ars' },
              {
                key: 'total',
                header: 'Total',
                type: 'currency_ars',
                formula: 'IFERROR(B{r}*C{r},0)',
              },
            ],
            rows: 20,
            examples: [{ item: 'Pan', qty: 2, price: 1500 }],
            totals: [{ key: 'total', fn: 'SUM' }],
          },
        ],
        value_note: 'Planilla lista para usar.',
      } as never)}, 'planilla', 'bump'),
      (${comp.cal}, ${productId}, 'calendar', 'Plan de 7 días', 2, ${db.sql.json({
        title: 'Plan de 7 días',
        howTo: ['Imprimilo y pegalo en la heladera.'],
        days: Array.from({ length: 7 }, (_, i) => ({
          label: `Día ${i + 1}`,
          title: 'Ordenar',
          tasks: ['Anotar gastos'],
        })),
        value_note: 'Para arrancar.',
      } as never)}, 'plan-7-dias', 'main')`;
    let n = 0;
    for (let ch = 1; ch <= 4; ch++)
      for (let s = 1; s <= 2; s++) {
        n++;
        await db.sql`insert into product_sections (id, component_id, section_key, chapter_index, section_index, chapter_title,
                                                   title, brief, target_words, markdown, status, revision)
                     values (${newId()}, ${comp.ebook}, ${`ebook/c0${ch}-s0${s}`}, ${ch - 1}, ${s - 1}, ${`Capítulo ${ch}: ordenar`},
                             ${`Sección ${s}`}, 'brief', 900, ${sectionText(n, src)}, 'fact_checked', 1)`;
      }
  }, 60_000);
  afterAll(async () => {
    await db?.drop();
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it('labels the edition in Buenos Aires time', () => {
    expect(editionLabel(new Date('2026-12-09T12:00:00Z'))).toBe('Edición diciembre 2026');
  });

  it('renders every component, runs the QA, stores the files and records the reports', async () => {
    const store = new FsAssetStore(dir);
    const report = await buildProduct({ sql: db.sql, store, product: config.product }, productId);
    const byKey = Object.fromEntries(report.components.map((c) => [c.key, c]));
    expect(report.passed, report.reason).toBe(true);
    expect(byKey.ebook!.useful_pages).toBeGreaterThanOrEqual(20);
    expect(byKey.ebook!.checks.find((c) => c.id === 'toc_matches')?.ok).toBe(true);
    expect(byKey.planilla!.formula_cells).toBeGreaterThan(0);
    expect(byKey['plan-7-dias']!.pages).toBeGreaterThanOrEqual(2);

    // The stored PDF is the one we checked, with the finance disclaimer in it.
    const pdf = await readFile(join(dir, 'products', byKey.ebook!.asset!.path));
    const ins = await inspectPdf(new Uint8Array(pdf));
    expect(ins.pageTexts.join(' ').normalize('NFKC').replace(/\s+/g, ' ')).toMatch(
      /no asesoramiento financiero/i,
    );
    const assets = await db.sql<{ kind: string; n: number }[]>`
      select kind, count(*)::int as n from assets where owner_type = 'product_component' group by kind order by kind`;
    expect(assets).toEqual([
      { kind: 'pdf', n: 2 },
      { kind: 'xlsx', n: 1 },
    ]);
    const comps = await db.sql<
      { status: string }[]
    >`select status from product_components where product_id = ${productId}`;
    expect(comps.every((c) => c.status === 'qa_passed')).toBe(true);

    await recordBuild(db.sql, productId, { report });
    await recordBuild(db.sql, productId, { error: 'chromium crashed' });
    const [q] = await db.sql<{ d: { passed: boolean | null; attempts: number } }[]>`
      select quality_report->'deterministic' as d from products where id = ${productId}`;
    expect(q!.d).toMatchObject({ passed: null, attempts: 2 });
  }, 240_000);

  it('fails the gate (without throwing) when the ebook is too short or a [[CHECK]] is left', async () => {
    await db.sql`update product_sections set markdown = markdown || ' dato [[CHECK]]' where section_key = 'ebook/c01-s01'`;
    await db.sql`update products set outline = '{"min_useful_pages": 200}'::jsonb where id = ${productId}`;
    const report = await buildProduct(
      { sql: db.sql, store: new FsAssetStore(dir), product: config.product },
      productId,
    );
    expect(report.passed).toBe(false);
    expect(report.reason).toMatch(/useful_pages/);
    expect(report.reason).toMatch(/checks_resolved/);
  }, 240_000);
});

import type { Sql } from 'postgres';
import { disclaimersFor, type ProductConfig } from '@autonoma/config';
import { PRODUCTS_BUCKET, type AssetStore } from '@autonoma/integration-storage';
import {
  checkContent,
  checkPdf,
  inspectPdf,
  passes,
  usefulPages,
  type QaCheck,
} from '@autonoma/product-qa';
import { CalendarSpec, EBOOK_LIKE, SheetSpec } from '@autonoma/product-spec';
import { newId } from '@autonoma/shared';
import {
  buildCalendarHtml,
  buildEbookHtml,
  DEFAULT_THEME,
  launchBrowser,
  printPdf,
  type BrandTheme,
} from '@autonoma/template-ebook';
import { buildWorkbook, validateXlsx } from '@autonoma/template-sheets';
import {
  ebookDoc,
  editionLabel,
  loadBuildProduct,
  minUsefulPagesFor,
  type BuildComponent,
  type BuildProduct,
} from './assemble.js';

type Browser = Awaited<ReturnType<typeof launchBrowser>>;

export interface BuildDeps {
  sql: Sql;
  store: AssetStore;
  product: ProductConfig;
  /** Brand colour until Etapa 5 assigns brands. */
  primary?: string;
  soffice?: string;
  now?: () => Date;
}

export interface ComponentReport {
  key: string;
  kind: string;
  offer_role: string;
  passed: boolean;
  pages?: number;
  useful_pages?: number;
  words?: number;
  formula_cells?: number;
  render_ms?: number;
  asset?: { bucket: string; path: string; bytes: number; sha256: string };
  checks: QaCheck[];
}

export interface BuildReport {
  passed: boolean;
  reason?: string;
  components: ComponentReport[];
}

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const isEbookLike = (kind: string): boolean => (EBOOK_LIKE as readonly string[]).includes(kind);

async function store(
  deps: BuildDeps,
  p: BuildProduct,
  c: BuildComponent,
  data: Uint8Array,
  ext: 'pdf' | 'xlsx',
  generator: Record<string, unknown>,
): Promise<ComponentReport['asset']> {
  const path = `p/${p.id}/v${p.version}/${c.key}.${ext}`;
  const obj = await deps.store.put(
    PRODUCTS_BUCKET,
    path,
    data,
    ext === 'pdf' ? 'application/pdf' : XLSX_TYPE,
  );
  await deps.sql`delete from assets where owner_type = 'product_component' and owner_id = ${c.id}`;
  await deps.sql`
    insert into assets (id, owner_type, owner_id, kind, storage_bucket, storage_path, bytes, sha256, generator, ai_generated)
    values (${newId()}, 'product_component', ${c.id}, ${ext}, ${obj.bucket}, ${obj.path}, ${obj.bytes},
            ${obj.sha256}, ${deps.sql.json(generator as never)}, ${isEbookLike(c.kind)})`;
  return { bucket: obj.bucket, path: obj.path, bytes: obj.bytes, sha256: obj.sha256 };
}

async function buildEbookLike(
  deps: BuildDeps,
  p: BuildProduct,
  c: BuildComponent,
  browser: Browser,
  disclaimers: string[],
  edition: string,
): Promise<ComponentReport> {
  const doc = ebookDoc(c, p, disclaimers, edition);
  const html = buildEbookHtml(doc, { style: p.style, theme: themeFor(deps, p) });
  const pdf = await printPdf(html.html, { browser });
  const ins = await inspectPdf(pdf.pdf);
  const t = deps.product.qa;
  const checks = [
    ...checkPdf(
      ins,
      {
        chapterTitles: doc.chapters.map((ch) => ch.title),
        minUsefulPages: minUsefulPagesFor(c, p, t.min_useful_pages),
        requiredDisclaimers: disclaimers,
      },
      t,
    ),
    ...checkContent(
      {
        text: c.sections.map((s) => s.markdown ?? '').join('\n\n'),
        sourceExcerpts: p.sources.flatMap((s) => (s.excerpt ? [s.excerpt] : [])),
        unresolvedChecks: html.unresolvedChecks,
        unknownCitations: html.unknownCitations,
      },
      t,
    ),
  ];
  const passed = passes(checks);
  return {
    key: c.key,
    kind: c.kind,
    offer_role: c.offerRole,
    passed,
    pages: ins.pages,
    useful_pages: usefulPages(ins, t.useful_page_min_chars),
    words: html.words,
    render_ms: pdf.renderMs,
    asset: await store(deps, p, c, pdf.pdf, 'pdf', {
      template: 'ebook',
      style: p.style,
      edition,
      cited_sources: html.citedSourceIds.length,
    }),
    checks,
  };
}

async function buildSheet(
  deps: BuildDeps,
  p: BuildProduct,
  c: BuildComponent,
): Promise<ComponentReport> {
  const spec = SheetSpec.parse(stripMeta(c.spec));
  const wb = await buildWorkbook(spec, { brandName: p.name, primary: deps.primary ?? '#1f3a5f' });
  const v = await validateXlsx(wb.xlsx, deps.soffice ? { soffice: deps.soffice } : {});
  const checks: QaCheck[] = [
    {
      id: 'xlsx_opens',
      ok: v.sheets.length > 0,
      severity: 'block',
      detail: `${v.sheets.length} hojas: ${v.sheets.join(', ')}`,
    },
    {
      id: 'formulas_compute',
      ok: v.ok && v.formulaCells === wb.formulaCells,
      severity: 'block',
      detail: v.errors.length
        ? `${v.errors.length} errores: ${v.errors
            .slice(0, 3)
            .map((e) => `${e.sheet}!${e.address} ${e.error}`)
            .join('; ')}`
        : `${v.formulaCells}/${wb.formulaCells} fórmulas calculan (${v.uncomputed} sin valor)`,
    },
  ];
  const passed = passes(checks);
  return {
    key: c.key,
    kind: c.kind,
    offer_role: c.offerRole,
    passed,
    formula_cells: wb.formulaCells,
    asset: await store(deps, p, c, wb.xlsx, 'xlsx', {
      template: 'sheets',
      recalculated_by: 'libreoffice',
    }),
    checks,
  };
}

async function buildCalendar(
  deps: BuildDeps,
  p: BuildProduct,
  c: BuildComponent,
  browser: Browser,
  disclaimers: string[],
  edition: string,
): Promise<ComponentReport> {
  const spec = CalendarSpec.parse({ ...stripMeta(c.spec), editionLabel: edition, disclaimers });
  const { html } = buildCalendarHtml(spec, themeFor(deps, p));
  const pdf = await printPdf(html, { browser });
  const ins = await inspectPdf(pdf.pdf);
  const checks = checkPdf(
    ins,
    { chapterTitles: [], minUsefulPages: 1, requiredDisclaimers: disclaimers },
    // Printable grids carry little text per page: a page with a day box is useful.
    { ...deps.product.qa, useful_page_min_chars: 60 },
  );
  return {
    key: c.key,
    kind: c.kind,
    offer_role: c.offerRole,
    passed: passes(checks),
    pages: ins.pages,
    render_ms: pdf.renderMs,
    asset: await store(deps, p, c, pdf.pdf, 'pdf', { template: 'calendar', edition }),
    checks,
  };
}

/** Cover label and © line use the brand (§13); its palette colors the PDF. */
const themeFor = (deps: BuildDeps, p: BuildProduct): BrandTheme => ({
  ...DEFAULT_THEME,
  name: p.brand?.name ?? p.name,
  ...(p.brand ? { primary: p.brand.primary, accent: p.brand.accent } : {}),
  ...(deps.primary ? { primary: deps.primary } : {}),
});

/** Component spec as stored by product_set_outline, minus the fields that are not the template's. */
function stripMeta(spec: Record<string, unknown>): Record<string, unknown> {
  const rest = { ...spec };
  delete rest.value_note;
  return rest;
}

/**
 * Etapa 4 `designed` step: render every component, run the deterministic QA (§12.5), store the
 * files (private bucket) and record per-component and product reports. Never throws on a QA
 * failure (that is a result); throws only when rendering itself breaks.
 */
export async function buildProduct(deps: BuildDeps, productId: string): Promise<BuildReport> {
  const p = await loadBuildProduct(deps.sql, productId);
  const disclaimers = disclaimersFor(deps.product, p.riskFlags);
  const edition = editionLabel((deps.now ?? (() => new Date()))());
  const browser = await launchBrowser();
  const components: ComponentReport[] = [];
  try {
    for (const c of p.components) {
      const r = isEbookLike(c.kind)
        ? await buildEbookLike(deps, p, c, browser, disclaimers, edition)
        : c.kind === 'spreadsheet'
          ? await buildSheet(deps, p, c)
          : c.kind === 'calendar'
            ? await buildCalendar(deps, p, c, browser, disclaimers, edition)
            : null;
      if (!r) throw new Error(`no generator for component kind ${c.kind}`);
      components.push(r);
      await deps.sql`
        update product_components set status = ${r.passed ? 'qa_passed' : 'failed'},
          qa_report = ${deps.sql.json(r as never)}
        where id = ${c.id}`;
    }
  } finally {
    await browser.close();
  }
  const failed = components.flatMap((c) =>
    c.checks
      .filter((k) => !k.ok && k.severity === 'block')
      .map((k) => `${c.key}: ${k.id} (${k.detail})`),
  );
  return {
    passed: failed.length === 0,
    ...(failed.length ? { reason: failed.slice(0, 5).join('; ') } : {}),
    components,
  };
}

/** Record a build in products.quality_report.deterministic (the pipeline reads it). */
export async function recordBuild(
  sql: Sql,
  productId: string,
  outcome: { report: BuildReport } | { error: string },
): Promise<void> {
  const [row] = await sql<{ attempts: number | null }[]>`
    select (quality_report->'deterministic'->>'attempts')::int as attempts from products where id = ${productId}`;
  const attempts = (row?.attempts ?? 0) + 1;
  const det =
    'report' in outcome
      ? {
          passed: outcome.report.passed,
          attempts,
          ...(outcome.report.reason ? { reason: outcome.report.reason } : {}),
          components: outcome.report.components.map((c) => ({
            key: c.key,
            passed: c.passed,
            pages: c.pages ?? null,
            useful_pages: c.useful_pages ?? null,
          })),
          at: new Date().toISOString(),
        }
      : {
          passed: null,
          attempts,
          error: outcome.error.slice(0, 1000),
          at: new Date().toISOString(),
        };
  await sql`
    update products set quality_report = coalesce(quality_report, '{}'::jsonb) || ${sql.json({ deterministic: det } as never)}
    where id = ${productId}`;
}

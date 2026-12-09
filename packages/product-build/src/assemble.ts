import type { Sql, TransactionSql } from 'postgres';
import { WORDS_PER_PAGE, type ProductStyle } from '@autonoma/product-spec';
import type { EbookDoc } from '@autonoma/template-ebook';

type Db = Sql | TransactionSql;

export interface BuildSection {
  key: string;
  chapterIndex: number;
  sectionIndex: number;
  chapterTitle: string;
  chapterObjective: string | null;
  title: string | null;
  markdown: string | null;
  status: string;
  targetWords: number;
}

export interface BuildComponent {
  id: string;
  key: string;
  kind: string;
  title: string;
  offerRole: 'main' | 'bump';
  spec: Record<string, unknown>;
  sections: BuildSection[];
}

export interface BuildSource {
  id: string;
  title: string;
  url: string;
  excerpt: string | null;
}

export interface BuildProduct {
  id: string;
  slug: string;
  name: string;
  version: number;
  style: ProductStyle;
  riskFlags: string[];
  minUsefulPages: number | null;
  components: BuildComponent[];
  sources: BuildSource[];
  /** The product's brand (§13): its name and colors go on the PDFs. */
  brand: { name: string; primary: string; accent: string } | null;
}

/** Everything the renderers need, read from the catalog (sections in outline order). */
export async function loadBuildProduct(sql: Db, productId: string): Promise<BuildProduct> {
  const [p] = await sql<
    {
      id: string;
      slug: string;
      name: string;
      version: number;
      style: ProductStyle | null;
      risk_flags: string[];
      source_ids: string[];
      min_pages: number | null;
      brand_name: string | null;
      brand_primary: string | null;
      brand_accent: string | null;
    }[]
  >`
    select p.id, p.slug, p.name, p.version, p.style, p.risk_flags, p.source_ids,
           (p.outline->>'min_useful_pages')::int as min_pages,
           b.name as brand_name, b.identity->'palette'->>'primary' as brand_primary,
           b.identity->'palette'->>'accent' as brand_accent
    from products p left join brands b on b.id = p.brand_id
    where p.id = ${productId}`;
  if (!p) throw new Error(`unknown product ${productId}`);
  if (!p.style) throw new Error(`product ${productId} has no outline (style)`);
  const comps = await sql<
    {
      id: string;
      component_key: string;
      kind: string;
      title: string;
      offer_role: 'main' | 'bump';
      spec: Record<string, unknown>;
    }[]
  >`
    select id, component_key, kind, title, offer_role, spec
    from product_components where product_id = ${productId} order by sort_order`;
  const sections = await sql<
    {
      component_id: string;
      section_key: string;
      chapter_index: number;
      section_index: number;
      chapter_title: string;
      chapter_objective: string | null;
      title: string | null;
      markdown: string | null;
      status: string;
      target_words: number;
    }[]
  >`
    select s.component_id, s.section_key, s.chapter_index, s.section_index, s.chapter_title, s.chapter_objective,
           s.title, s.markdown, s.status, s.target_words
    from product_sections s join product_components c on c.id = s.component_id
    where c.product_id = ${productId}
    order by s.section_key`;
  const sources = p.source_ids.length
    ? await sql<BuildSource[]>`
        select id, title, url, excerpt from sources
        where id = any(${p.source_ids}) and verify_status in ('verified','blocked')`
    : [];
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    version: p.version,
    style: p.style,
    riskFlags: p.risk_flags,
    minUsefulPages: p.min_pages,
    components: comps.map((c) => ({
      id: c.id,
      key: c.component_key,
      kind: c.kind,
      title: c.title,
      offerRole: c.offer_role,
      spec: c.spec,
      sections: sections
        .filter((s) => s.component_id === c.id)
        .map((s) => ({
          key: s.section_key,
          chapterIndex: s.chapter_index,
          sectionIndex: s.section_index,
          chapterTitle: s.chapter_title,
          chapterObjective: s.chapter_objective,
          title: s.title,
          markdown: s.markdown,
          status: s.status,
          targetWords: s.target_words,
        })),
    })),
    sources,
    brand:
      p.brand_name && p.brand_primary && p.brand_accent
        ? { name: p.brand_name, primary: p.brand_primary, accent: p.brand_accent }
        : null,
  };
}

/** "Edición diciembre 2026" in Buenos Aires time. */
export function editionLabel(now: Date): string {
  const month = new Intl.DateTimeFormat('es-AR', {
    month: 'long',
    year: 'numeric',
    timeZone: 'America/Argentina/Buenos_Aires',
  }).format(now);
  return `Edición ${month.replace(' de ', ' ')}`;
}

/** Group an ebook-like component's sections into chapters for the template. */
export function ebookDoc(
  c: BuildComponent,
  p: BuildProduct,
  disclaimers: string[],
  edition: string,
): EbookDoc {
  const missing = c.sections.filter((s) => s.status !== 'fact_checked' || !s.markdown);
  if (missing.length)
    throw new Error(
      `component ${c.key} has sections not fact-checked: ${missing.map((s) => s.key).join(', ')}`,
    );
  const chapters = new Map<number, EbookDoc['chapters'][number]>();
  for (const s of c.sections) {
    const ch = chapters.get(s.chapterIndex) ?? {
      title: s.chapterTitle,
      ...(s.chapterObjective ? { objective: s.chapterObjective } : {}),
      sections: [],
    };
    ch.sections.push({ ...(s.title ? { title: s.title } : {}), markdown: s.markdown! });
    chapters.set(s.chapterIndex, ch);
  }
  const subtitle = typeof c.spec.subtitle === 'string' ? c.spec.subtitle : undefined;
  return {
    kind: c.kind as EbookDoc['kind'],
    title: c.title,
    ...(subtitle ? { subtitle } : {}),
    editionLabel: edition,
    disclaimers,
    chapters: [...chapters.entries()].sort(([a], [b]) => a - b).map(([, ch]) => ch),
    sources: p.sources.map((s) => ({ id: s.id, title: s.title, url: s.url })),
  };
}

/** Useful pages a component must reach: the main ebook's minimum, ~60% of plan for bonuses. */
export function minUsefulPagesFor(
  c: BuildComponent,
  p: BuildProduct,
  productMinimum: number,
): number {
  if (c.kind === 'ebook' && c.offerRole === 'main') return p.minUsefulPages ?? productMinimum;
  const words = c.sections.reduce((n, s) => n + s.targetWords, 0);
  return Math.max(2, Math.floor((words / WORDS_PER_PAGE[p.style]) * 0.6));
}

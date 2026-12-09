import { z } from 'zod';
import { CalendarSpec } from './calendar.js';
import { SheetSpec } from './sheet.js';

/** Components rendered from Markdown sections with the ebook template. */
export const EBOOK_LIKE = ['ebook', 'bonus_ebook', 'guide', 'checklist'] as const;
export type EbookLikeKind = (typeof EBOOK_LIKE)[number];
export const STYLES = ['clasico', 'moderno'] as const;
export type ProductStyle = (typeof STYLES)[number];

/** Rough words per useful page by template style (6×9 serif vs A4 sans), for planning only. */
export const WORDS_PER_PAGE: Record<ProductStyle, number> = { clasico: 260, moderno: 450 };

export const OutlineSection = z.strictObject({
  title: z.string().min(2).max(160),
  brief: z
    .string()
    .min(30)
    .max(1500)
    .describe('Qué tiene que cubrir la sección, con qué ejemplos argentinos y qué datos.'),
  target_words: z.int().min(300).max(2500),
  source_ids: z
    .array(z.uuid())
    .max(8)
    .default([])
    .describe('Fuentes de la oportunidad que la sección debe usar (ids de product_get_brief).'),
});

export const OutlineChapter = z.strictObject({
  title: z.string().min(2).max(160),
  objective: z
    .string()
    .min(10)
    .max(400)
    .describe('Qué puede hacer el lector al terminar el capítulo.'),
  sections: z.array(OutlineSection).min(1).max(8),
});

const ComponentBase = {
  key: z.string().regex(/^[a-z][a-z0-9-]{1,40}$/, 'kebab-case'),
  title: z.string().min(3).max(140),
  subtitle: z.string().max(240).optional(),
  offer: z
    .enum(['main', 'bump'])
    .describe('main: parte del pack principal; bump: el bono del checkout (§12.6).'),
  value_note: z
    .string()
    .min(20)
    .max(600)
    .describe('Por qué vale por sí mismo (honesto, sin exagerar).'),
};

export const EbookComponent = z.strictObject({
  ...ComponentBase,
  kind: z.enum(EBOOK_LIKE),
  chapters: z.array(OutlineChapter).min(1).max(16),
});
export const SheetComponent = z.strictObject({
  ...ComponentBase,
  kind: z.literal('spreadsheet'),
  sheet: SheetSpec,
});
export const CalendarDraft = CalendarSpec.omit({ editionLabel: true, disclaimers: true });
export const CalendarComponent = z.strictObject({
  ...ComponentBase,
  kind: z.literal('calendar'),
  calendar: CalendarDraft,
});

export const OutlineComponent = z.union([EbookComponent, SheetComponent, CalendarComponent]);
export type OutlineComponent = z.infer<typeof OutlineComponent>;
export type EbookComponent = z.infer<typeof EbookComponent>;

export const ProductOutline = z
  .strictObject({
    name: z.string().min(3).max(120),
    slug: z.string().regex(/^[a-z0-9][a-z0-9-]{2,60}$/),
    promise: z
      .string()
      .min(20)
      .max(300)
      .describe('Qué logra el comprador, concreto y sin promesas garantizadas.'),
    avatar: z.string().min(30).max(1200),
    not_for: z.array(z.string().min(5).max(200)).min(1).max(6),
    style: z.enum(STYLES),
    components: z.array(OutlineComponent).min(2).max(6),
    bump_pitch: z
      .string()
      .min(20)
      .max(400)
      .describe('Texto honesto del checkbox del checkout: qué incluye y para quién sirve.'),
    min_useful_pages: z.int().min(20).max(200).optional(),
    pages_justification: z.string().min(100).max(1500).optional(),
  })
  .superRefine((o, ctx) => {
    const keys = new Set(o.components.map((c) => c.key));
    if (keys.size !== o.components.length)
      ctx.addIssue({ code: 'custom', message: 'component keys must be unique' });
    const mains = o.components.filter((c) => c.kind === 'ebook' && c.offer === 'main');
    if (mains.length !== 1)
      ctx.addIssue({
        code: 'custom',
        message: 'exactly one component must be kind "ebook" with offer "main" (the main ebook)',
      });
    const bumps = o.components.filter((c) => c.offer === 'bump');
    if (bumps.length !== 1)
      ctx.addIssue({
        code: 'custom',
        message: 'exactly one component must have offer "bump" (§12.6 checkout bonus)',
      });
    if (bumps[0]?.kind === 'ebook')
      ctx.addIssue({
        code: 'custom',
        message:
          'the bump cannot be the main ebook kind; use bonus_ebook, guide, checklist, spreadsheet or calendar',
      });
    if (o.min_useful_pages !== undefined && !o.pages_justification)
      ctx.addIssue({ code: 'custom', message: 'min_useful_pages needs pages_justification' });
    const sections = o.components.reduce(
      (n, c) => n + ('chapters' in c ? c.chapters.reduce((m, ch) => m + ch.sections.length, 0) : 0),
      0,
    );
    if (sections > 70)
      ctx.addIssue({ code: 'custom', message: `too many sections (${sections} > 70)` });
  });
export type ProductOutline = z.infer<typeof ProductOutline>;

export const plannedWords = (c: EbookComponent): number =>
  c.chapters.reduce((n, ch) => n + ch.sections.reduce((m, s) => m + s.target_words, 0), 0);

/** Planning estimate of useful pages for an ebook-like component. */
export const estimatedPages = (c: EbookComponent, style: ProductStyle): number =>
  Math.floor(plannedWords(c) / WORDS_PER_PAGE[style]);

/** Stable section key inside a product: <component>/c<NN>-s<NN>. */
export const sectionKey = (componentKey: string, chapter: number, section: number): string =>
  `${componentKey}/c${String(chapter + 1).padStart(2, '0')}-s${String(section + 1).padStart(2, '0')}`;

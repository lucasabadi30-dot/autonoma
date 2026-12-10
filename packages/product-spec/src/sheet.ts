import { z } from 'zod';

/** Functions a spec may use. Anything else (WEBSERVICE, HYPERLINK, INDIRECT…) is rejected. */
export const ALLOWED_FUNCTIONS = [
  'SUM',
  'SUMIF',
  'SUMIFS',
  'SUMPRODUCT',
  'AVERAGE',
  'AVERAGEIF',
  'MIN',
  'MAX',
  'COUNT',
  'COUNTA',
  'COUNTIF',
  'COUNTIFS',
  'COUNTBLANK',
  'IF',
  'IFERROR',
  'AND',
  'OR',
  'NOT',
  'ROUND',
  'ROUNDUP',
  'ROUNDDOWN',
  'ABS',
  'TODAY',
  'DATE',
  'YEAR',
  'MONTH',
  'DAY',
  'WEEKDAY',
  'EDATE',
  'EOMONTH',
  'DAYS',
  'NETWORKDAYS',
  'TEXT',
  'LEN',
  'CONCATENATE',
  'UPPER',
  'LOWER',
  'TRIM',
  'VLOOKUP',
  'INDEX',
  'MATCH',
  'PMT',
  'FV',
  'PV',
  'RATE',
  'NPER',
  'MEDIAN',
  'PRODUCT',
  'POWER',
  'SQRT',
] as const;

const FUNCTION_CALL = /([A-Z][A-Z0-9.]*)\s*\(/g;
// Cell refs, operators, numbers, quoted strings, sheet-local ranges and the {r} row placeholder.
const FORMULA_CHARS = /^[A-Za-z0-9{}$:.,;+\-*/^&()<>=%" _áéíóúñÁÉÍÓÚÑ]*$/;

export function checkFormula(formula: string): string | null {
  if (formula.startsWith('=')) return 'formula must not start with "="';
  if (formula.length > 400) return 'formula too long';
  if (!FORMULA_CHARS.test(formula))
    return 'formula has disallowed characters (no sheet refs with !, no external links)';
  for (const m of formula.matchAll(FUNCTION_CALL)) {
    const fn = m[1]!;
    if (!(ALLOWED_FUNCTIONS as readonly string[]).includes(fn)) return `function ${fn} not allowed`;
  }
  return null;
}

/** Spreadsheet column letter for a 0-based column index (0 → A, 26 → AA). */
export function columnLetter(index: number): string {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    out = String.fromCharCode(65 + m) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

const WORD = /[A-Za-z_áéíóúñÁÉÍÓÚÑ][A-Za-z0-9_.áéíóúñÁÉÍÓÚÑ]*(\s*\()?/g;

/** Applies fn to the parts of a formula outside quoted strings. */
function outsideQuotes(formula: string, fn: (part: string) => string): string {
  return formula
    .split(/("[^"]*")/)
    .map((part, i) => (i % 2 ? part : fn(part)))
    .join('');
}

/**
 * A formula may name a column of its own table by key ("real-previsto"): that means the cell of
 * that column in the same row. Rewrites those keys to references ("D{r}-C{r}").
 */
export function resolveColumnKeys(formula: string, keys: readonly string[]): string {
  return outsideQuotes(formula, (part) =>
    part.replace(WORD, (word, call?: string) => {
      if (call) return word;
      const i = keys.indexOf(word);
      return i < 0 ? word : `${columnLetter(i)}{r}`;
    }),
  );
}

/**
 * The first word in a formula that is not a function call, a cell or column reference, a
 * boolean or a column key of its table; LibreOffice computes such a name as #NAME?.
 */
export function unknownName(formula: string, keys: readonly string[]): string | null {
  const resolved = resolveColumnKeys(formula, keys).replaceAll('{r}', '1');
  let found: string | null = null;
  outsideQuotes(resolved, (part) => {
    for (const m of part.matchAll(WORD)) {
      const word = m[0];
      if (m[1] || /^[A-Z]{1,3}\d*$/.test(word) || word === 'TRUE' || word === 'FALSE') continue;
      found ??= word;
    }
    return part;
  });
  return found;
}

const Formula = z
  .string()
  .min(1)
  .superRefine((f, ctx) => {
    const err = checkFormula(f);
    if (err) ctx.addIssue({ code: 'custom', message: err });
  });

export const COLUMN_TYPES = [
  'text',
  'number',
  'integer',
  'currency_ars',
  'percent',
  'date',
  'list',
  'checkbox',
] as const;

export const SheetColumn = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{0,30}$/),
  header: z.string().min(1).max(40),
  type: z.enum(COLUMN_TYPES),
  width: z.number().int().min(6).max(60).optional(),
  /** Values for type=list (dropdown). */
  options: z.array(z.string().min(1).max(40)).min(2).max(30).optional(),
  /** Per-row formula; {r} is the row number, other columns by letter (A, B…) e.g. "C{r}*D{r}". */
  formula: Formula.optional(),
  note: z.string().max(200).optional(),
});

export const SheetTable = z
  .object({
    name: z
      .string()
      .min(1)
      .max(28)
      .regex(/^[^\\/?*[\]:]+$/),
    title: z.string().min(1).max(80),
    columns: z.array(SheetColumn).min(1).max(20),
    /** Blank input rows (e.g. 31 for a month). */
    rows: z.number().int().min(1).max(400),
    /** Example values (by column key) for the first rows; also used to test formulas. */
    examples: z
      .array(z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])))
      .max(10)
      .default([]),
    totals: z
      .array(z.object({ key: z.string(), fn: z.enum(['SUM', 'AVERAGE', 'COUNTA', 'MIN', 'MAX']) }))
      .max(20)
      .default([]),
    highlights: z
      .array(
        z.object({
          key: z.string(),
          op: z.enum(['lessThan', 'greaterThan', 'equal']),
          value: z.number(),
          tone: z.enum(['good', 'bad', 'warn']),
        }),
      )
      .max(10)
      .default([]),
  })
  .superRefine((t, ctx) => {
    const keys = new Set(t.columns.map((c) => c.key));
    if (keys.size !== t.columns.length)
      ctx.addIssue({ code: 'custom', message: 'duplicate column keys' });
    const order = t.columns.map((c) => c.key);
    for (const c of t.columns) {
      if (c.type === 'list' && !c.options)
        ctx.addIssue({ code: 'custom', message: `column ${c.key}: list needs options` });
      const name = c.formula ? unknownName(c.formula, order) : null;
      if (name)
        ctx.addIssue({
          code: 'custom',
          message: `column ${c.key}: unknown name ${name} in formula (use cell references like C{r} or column keys of this table)`,
        });
    }
    for (const x of [...t.totals, ...t.highlights]) {
      if (!keys.has(x.key))
        ctx.addIssue({ code: 'custom', message: `unknown column key ${x.key}` });
    }
  });

export const SheetSpec = z.object({
  title: z.string().min(3).max(100),
  instructions: z.array(z.string().min(3).max(400)).min(1).max(15),
  tables: z.array(SheetTable).min(1).max(8),
});
export type SheetSpec = z.infer<typeof SheetSpec>;
export type SheetTable = z.infer<typeof SheetTable>;

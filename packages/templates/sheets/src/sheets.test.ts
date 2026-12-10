import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { buildWorkbook, checkFormula, colLetter, SheetSpec, validateXlsx } from './index.js';

const hasSoffice = (() => {
  try {
    execFileSync('soffice', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

const theme = { brandName: 'Marca de prueba', primary: '#1f3a5f' };

const spec = (formula: string): SheetSpec =>
  SheetSpec.parse({
    title: 'Control de gastos del mes',
    instructions: ['Cargá cada gasto en una fila.', 'El total se calcula solo.'],
    tables: [
      {
        name: 'Gastos',
        title: 'Gastos de diciembre',
        columns: [
          { key: 'item', header: 'Ítem', type: 'text' },
          {
            key: 'cat',
            header: 'Categoría',
            type: 'list',
            options: ['Súper', 'Servicios', 'Otros'],
          },
          { key: 'qty', header: 'Cantidad', type: 'integer' },
          { key: 'price', header: 'Precio', type: 'currency_ars' },
          { key: 'total', header: 'Total', type: 'currency_ars', formula },
        ],
        rows: 31,
        examples: [
          { item: 'Pan', cat: 'Súper', qty: 2, price: 1500 },
          { item: 'Luz', cat: 'Servicios', qty: 1, price: 18000 },
        ],
        totals: [{ key: 'total', fn: 'SUM' }],
        highlights: [{ key: 'total', op: 'greaterThan', value: 10000, tone: 'warn' }],
      },
    ],
  });

describe('sheet spec', () => {
  it('rejects dangerous or foreign functions and external refs', () => {
    expect(checkFormula('WEBSERVICE("http://x")')).toMatch(/not allowed/);
    expect(checkFormula('HYPERLINK("http://x")')).toMatch(/not allowed/);
    expect(checkFormula('Sheet2!A1')).toMatch(/disallowed/);
    expect(checkFormula('=A1')).toMatch(/must not start/);
    expect(checkFormula('IFERROR(C{r}*D{r},0)')).toBeNull();
  });

  it('rejects bare names that are not column keys of the table', () => {
    expect(() => spec('Precio*cantidad')).toThrow(/unknown name Precio/);
    expect(() => spec('IF(qty=0,0,price*qty)')).not.toThrow();
    expect(() => spec('IF(item="Pan",0,price)')).not.toThrow();
  });

  it('letters columns like Excel', () => {
    expect([colLetter(0), colLetter(25), colLetter(26), colLetter(27)]).toEqual([
      'A',
      'Z',
      'AA',
      'AB',
    ]);
  });
});

// CI installs LibreOffice and must run these; locally they skip without it.
describe.skipIf(!hasSoffice && process.env.CI !== 'true')(
  'workbook + LibreOffice recalculation',
  () => {
    it('builds a workbook whose formulas compute without errors', async () => {
      const { xlsx, formulaCells } = await buildWorkbook(spec('IFERROR(C{r}*D{r},0)'), theme);
      expect(formulaCells).toBe(32);
      const v = await validateXlsx(xlsx);
      expect(v.sheets).toEqual(['Instrucciones', 'Gastos']);
      expect(v.formulaCells).toBe(32);
      expect(v.errors).toEqual([]);
      expect(v.ok).toBe(true);
    }, 120_000);

    it('turns column keys into same-row references', async () => {
      const { xlsx } = await buildWorkbook(spec('IF(qty=0,0,price*qty)'), theme);
      const v = await validateXlsx(xlsx);
      expect(v.errors).toEqual([]);
      expect(v.ok).toBe(true);
    }, 120_000);

    it('reports formula errors found by recalculation', async () => {
      const { xlsx } = await buildWorkbook(spec('D{r}/C{r}'), theme);
      const v = await validateXlsx(xlsx);
      expect(v.ok).toBe(false);
      expect(v.errors.some((e) => e.error === '#DIV/0!')).toBe(true);
    }, 120_000);
  },
);

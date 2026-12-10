import ExcelJS from 'exceljs';
import { SheetSpec, resolveColumnKeys, type SheetTable } from '@autonoma/product-spec';

export interface SheetTheme {
  brandName: string;
  primary: string; // #rrggbb
}

const argb = (hex: string): string =>
  `FF${(/^#[0-9a-f]{6}$/i.test(hex) ? hex : '#1f3a5f').slice(1).toUpperCase()}`;

const NUM_FMT: Record<string, string | undefined> = {
  number: '#,##0.00',
  integer: '#,##0',
  currency_ars: '"$ "#,##0',
  percent: '0%',
  date: 'dd/mm/yyyy',
};

const TONES = { good: 'FFD8F0DD', bad: 'FFF8D7D5', warn: 'FFFFF1C2' } as const;

export function colLetter(i: number): string {
  let n = i + 1;
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export interface WorkbookBuild {
  xlsx: Buffer;
  formulaCells: number;
}

export async function buildWorkbook(input: SheetSpec, theme: SheetTheme): Promise<WorkbookBuild> {
  const spec = SheetSpec.parse(input);
  const wb = new ExcelJS.Workbook();
  wb.creator = theme.brandName;
  wb.title = spec.title;
  wb.calcProperties.fullCalcOnLoad = true;
  const primary = argb(theme.primary);

  const info = wb.addWorksheet('Instrucciones', { views: [{ showGridLines: false }] });
  info.getColumn(1).width = 4;
  info.getColumn(2).width = 100;
  info.getCell('B2').value = spec.title;
  info.getCell('B2').font = { bold: true, size: 16, color: { argb: primary } };
  info.getCell('B3').value = theme.brandName;
  info.getCell('B3').font = { italic: true, color: { argb: 'FF666666' } };
  spec.instructions.forEach((line, i) => {
    const c = info.getCell(`B${5 + i}`);
    c.value = `${i + 1}. ${line}`;
    c.alignment = { wrapText: true, vertical: 'top' };
  });

  let formulaCells = 0;
  for (const t of spec.tables) formulaCells += addTable(wb, t, primary);
  const xlsx = Buffer.from(await wb.xlsx.writeBuffer());
  return { xlsx, formulaCells };
}

function addTable(wb: ExcelJS.Workbook, t: SheetTable, primary: string): number {
  const ws = wb.addWorksheet(t.name, { views: [{ state: 'frozen', ySplit: 3 }] });
  const HEADER = 3;
  const first = HEADER + 1;
  const last = HEADER + t.rows;
  let formulas = 0;
  const keys = t.columns.map((c) => c.key);

  ws.getCell('A1').value = t.title;
  ws.getCell('A1').font = { bold: true, size: 14, color: { argb: primary } };

  t.columns.forEach((c, i) => {
    const col = ws.getColumn(i + 1);
    col.width = c.width ?? Math.max(12, c.header.length + 4);
    const h = ws.getCell(HEADER, i + 1);
    h.value = c.header;
    h.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: primary } };
    h.alignment = { vertical: 'middle', wrapText: true };
    if (c.note) h.note = c.note;
  });

  for (let r = first; r <= last; r++) {
    const example = t.examples[r - first];
    t.columns.forEach((c, i) => {
      const cell = ws.getCell(r, i + 1);
      const fmt = NUM_FMT[c.type];
      if (fmt) cell.numFmt = fmt;
      if (c.formula) {
        cell.value = { formula: resolveColumnKeys(c.formula, keys).replaceAll('{r}', String(r)) };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F2F2' } };
        formulas++;
        return;
      }
      if (example && c.key in example) {
        const v = example[c.key]!;
        cell.value = c.type === 'date' && typeof v === 'string' ? new Date(`${v}T00:00:00Z`) : v;
      }
      if (c.type === 'list') {
        cell.dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: [`"${c.options!.join(',')}"`],
          showErrorMessage: true,
          errorTitle: 'Valor no válido',
          error: 'Elegí una opción de la lista.',
        };
      } else if (c.type === 'checkbox') {
        cell.dataValidation = { type: 'list', allowBlank: true, formulae: ['"✔"'] };
      } else if (['number', 'integer', 'currency_ars', 'percent'].includes(c.type)) {
        cell.dataValidation = {
          type: 'decimal',
          operator: 'greaterThanOrEqual',
          allowBlank: true,
          formulae: [0],
          showErrorMessage: true,
          errorTitle: 'Número no válido',
          error: 'Ingresá un número mayor o igual a 0.',
        };
      } else if (c.type === 'date') {
        cell.dataValidation = {
          type: 'date',
          operator: 'greaterThan',
          allowBlank: true,
          formulae: [new Date('2000-01-01T00:00:00Z')],
          showErrorMessage: true,
          error: 'Ingresá una fecha (dd/mm/aaaa).',
        };
      }
    });
  }

  if (t.totals.length) {
    const tr = last + 1;
    ws.getCell(tr, 1).value = 'Total';
    ws.getCell(tr, 1).font = { bold: true };
    for (const tot of t.totals) {
      const i = t.columns.findIndex((c) => c.key === tot.key);
      const L = colLetter(i);
      const cell = ws.getCell(tr, i + 1);
      cell.value = { formula: `${tot.fn}(${L}${first}:${L}${last})` };
      const fmt = NUM_FMT[t.columns[i]!.type];
      if (fmt) cell.numFmt = fmt;
      cell.font = { bold: true };
      cell.border = { top: { style: 'thin' } };
      formulas++;
    }
  }

  for (const h of t.highlights) {
    const i = t.columns.findIndex((c) => c.key === h.key);
    const L = colLetter(i);
    ws.addConditionalFormatting({
      ref: `${L}${first}:${L}${last}`,
      rules: [
        {
          type: 'cellIs',
          operator: h.op,
          formulae: [h.value],
          priority: 1,
          style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: TONES[h.tone] } } },
        },
      ],
    });
  }
  return formulas;
}

import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import ExcelJS from 'exceljs';

const run = promisify(execFile);

export interface FormulaError {
  sheet: string;
  address: string;
  formula: string;
  error: string;
}

export interface XlsxValidation {
  ok: boolean;
  /** Formula cells LibreOffice computed. */
  formulaCells: number;
  errors: FormulaError[];
  /** Formula cells with no computed value after recalculation. */
  uncomputed: number;
  sheets: string[];
}

/**
 * Opens the workbook in LibreOffice headless (recalculating every formula) and
 * reads the computed values back. A formula that yields #DIV/0!, #NAME?, #REF!…
 * or no value fails. Each run uses its own LibreOffice profile so runs can overlap.
 */
export async function validateXlsx(
  xlsx: Buffer,
  opts: { soffice?: string; timeoutMs?: number } = {},
): Promise<XlsxValidation> {
  const dir = await mkdtemp(join(tmpdir(), 'xlsx-check-'));
  try {
    const input = join(dir, 'in.xlsx');
    const outDir = join(dir, 'out');
    await writeFile(input, xlsx);
    await run(
      opts.soffice ?? 'soffice',
      [
        `-env:UserInstallation=${pathToFileURL(join(dir, 'profile')).href}`,
        '--headless',
        '--norestore',
        '--nolockcheck',
        '--convert-to',
        'xlsx',
        '--outdir',
        outDir,
        input,
      ],
      { timeout: opts.timeoutMs ?? 120_000 },
    );
    const wb = new ExcelJS.Workbook();
    const out = await readFile(join(outDir, 'in.xlsx'));
    await wb.xlsx.load(out as unknown as Parameters<typeof wb.xlsx.load>[0]);
    const errors: FormulaError[] = [];
    let formulaCells = 0;
    let uncomputed = 0;
    wb.eachSheet((ws) => {
      ws.eachRow((row) =>
        row.eachCell((cell) => {
          const f = cell.formula;
          if (!f) return;
          formulaCells++;
          const result = cell.result as unknown;
          if (result && typeof result === 'object' && 'error' in result) {
            errors.push({
              sheet: ws.name,
              address: cell.address,
              formula: f,
              error: String((result as { error: unknown }).error),
            });
          } else if (result === undefined || result === null) {
            uncomputed++;
          }
        }),
      );
    });
    const sheets: string[] = [];
    wb.eachSheet((ws) => sheets.push(ws.name));
    return {
      ok: errors.length === 0 && uncomputed === 0 && formulaCells > 0,
      formulaCells,
      errors,
      uncomputed,
      sheets,
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

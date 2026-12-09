import { chromium, type Browser } from 'playwright';

export interface PdfResult {
  pdf: Buffer;
  /** Page count reported by Paged.js (authoritative layout). */
  pages: number;
  renderMs: number;
}

export interface PrintOptions {
  timeoutMs?: number;
  /** Reuse a browser across renders (pipeline renders several components). */
  browser?: Browser;
}

/**
 * Prints self-contained Paged.js HTML to PDF. The page has no network: every
 * request is aborted, so fonts/scripts must be inline (buildEbookHtml does that).
 */
export async function printPdf(html: string, opts: PrintOptions = {}): Promise<PdfResult> {
  const started = Date.now();
  const timeout = opts.timeoutMs ?? 120_000;
  const browser = opts.browser ?? (await chromium.launch());
  try {
    const context = await browser.newContext({ javaScriptEnabled: true, offline: true });
    try {
      const page = await context.newPage();
      await page.route('**/*', (route) => route.abort());
      await page.setContent(html, { waitUntil: 'load', timeout });
      await page.waitForFunction('window.__pagedDone === true', undefined, { timeout });
      const pages = (await page.evaluate('window.__pagedTotal')) as number;
      const pdf = await page.pdf({
        preferCSSPageSize: true,
        printBackground: true,
        tagged: true,
        outline: true,
      });
      return { pdf, pages, renderMs: Date.now() - started };
    } finally {
      await context.close();
    }
  } finally {
    if (!opts.browser) await browser.close();
  }
}

export async function launchBrowser(): Promise<Browser> {
  return chromium.launch();
}

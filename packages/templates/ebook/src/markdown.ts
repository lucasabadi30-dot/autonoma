import { Marked, type Tokens } from 'marked';
import { SOURCE_MARKER } from '@autonoma/shared';

export { CHECK_MARKER, SOURCE_MARKER, countWords } from '@autonoma/shared';

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// LLM-written Markdown: raw HTML is shown as text, never interpreted; only
// http(s)/mailto links survive.
const marked = new Marked({
  gfm: true,
  breaks: false,
  renderer: {
    html(token: Tokens.HTML | Tokens.Tag): string {
      return escapeHtml(token.text);
    },
    link(token: Tokens.Link): string {
      const text = this.parser.parseInline(token.tokens);
      if (!/^(https?:|mailto:)/i.test(token.href)) return text;
      return `<a href="${escapeHtml(token.href)}">${text}</a>`;
    },
    image(token: Tokens.Image): string {
      return escapeHtml(token.text);
    },
  },
});

export interface CitationContext {
  /** source uuid → reference number (1-based), assigned in first-citation order. */
  numbers: Map<string, number>;
  /** uuids cited that are not in the product's source list. */
  unknown: Set<string>;
  known: Set<string>;
}

export function newCitationContext(sourceIds: string[]): CitationContext {
  return {
    numbers: new Map(),
    unknown: new Set(),
    known: new Set(sourceIds.map((s) => s.toLowerCase())),
  };
}

export function markdownToHtml(md: string, cites: CitationContext): string {
  const withRefs = md.replace(SOURCE_MARKER, (_m, rawId: string) => {
    const id = rawId.toLowerCase();
    if (!cites.known.has(id)) {
      cites.unknown.add(id);
      return '';
    }
    let n = cites.numbers.get(id);
    if (n === undefined) {
      n = cites.numbers.size + 1;
      cites.numbers.set(id, n);
    }
    // Placeholder survives Markdown untouched; swapped for a link after parsing.
    return `@@REF${n}@@`;
  });
  const html = marked.parse(withRefs, { async: false });
  return html.replace(
    /@@REF(\d+)@@/g,
    (_m, n: string) => `<sup class="ref"><a href="#src-${n}">${n}</a></sup>`,
  );
}

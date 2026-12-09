export const EBOOK_STYLES = ['clasico', 'moderno'] as const;
export type EbookStyle = (typeof EBOOK_STYLES)[number];

export interface BrandTheme {
  name: string;
  primary: string; // hex
  accent: string; // hex
}

export const DEFAULT_THEME: BrandTheme = {
  name: 'AUTÓNOMA',
  primary: '#1f3a5f',
  accent: '#c8553d',
};

const HEX = /^#[0-9a-f]{6}$/i;
export function safeColor(c: string, fallback: string): string {
  return HEX.test(c) ? c : fallback;
}

interface StyleDef {
  pageSize: string;
  margins: string;
  body: string;
  heading: string;
  baseSize: string;
  lineHeight: number;
}

const DEFS: Record<EbookStyle, StyleDef> = {
  // Book-like: 6×9 in, serif body.
  clasico: {
    pageSize: '6in 9in',
    margins: '0.8in 0.7in 0.85in 0.7in',
    body: "'Lora', serif",
    heading: "'Lora', serif",
    baseSize: '10.5pt',
    lineHeight: 1.5,
  },
  // Workbook-like: A4, sans body, bold display headings.
  moderno: {
    pageSize: 'A4',
    margins: '22mm 20mm 24mm 20mm',
    body: "'Inter', sans-serif",
    heading: "'Montserrat', sans-serif",
    baseSize: '10.5pt',
    lineHeight: 1.55,
  },
};

export function ebookCss(style: EbookStyle, theme: BrandTheme): string {
  const d = DEFS[style];
  const primary = safeColor(theme.primary, DEFAULT_THEME.primary);
  const accent = safeColor(theme.accent, DEFAULT_THEME.accent);
  return `
:root{--primary:${primary};--accent:${accent};}
@page{size:${d.pageSize};margin:${d.margins};
  @bottom-center{content:counter(page);font-family:${d.body};font-size:8.5pt;color:#555;}
  @top-center{content:string(chapter);font-family:${d.body};font-size:8pt;color:#777;letter-spacing:.04em;}
}
@page cover{margin:0;@bottom-center{content:none;}@top-center{content:none;}}
@page front{@top-center{content:none;}@bottom-center{content:none;}}
@page chapter-start{@top-center{content:none;}}
html{font-family:${d.body};font-size:${d.baseSize};line-height:${d.lineHeight};color:#1b1b1b;}
body{margin:0;}
.cover{page:cover;break-after:page;height:100%;}
.cover-inner{box-sizing:border-box;height:100%;padding:18% 12% 10%;background:var(--primary);color:#fff;display:flex;flex-direction:column;}
.cover .brand{font-family:${d.heading};font-weight:700;letter-spacing:.12em;text-transform:uppercase;font-size:9pt;opacity:.85;}
.cover h1{font-family:${d.heading};font-weight:${style === 'moderno' ? 800 : 700};font-size:${style === 'moderno' ? '30pt' : '26pt'};line-height:1.15;margin:auto 0 .4em;string-set:none;}
.cover .subtitle{font-size:12pt;opacity:.92;margin:0 0 2em;}
.cover .bar{height:6px;width:30%;background:var(--accent);margin-bottom:1.2em;}
.cover .edition{font-size:8.5pt;opacity:.8;margin-top:auto;}
.front{page:front;break-after:page;}
.front h2{font-family:${d.heading};color:var(--primary);font-size:14pt;margin:0 0 .8em;}
.disclaimer{hyphens:none;text-align:left;font-size:9pt;color:#333;border-left:3px solid var(--accent);padding:.2em 0 .2em .9em;margin:0 0 1em;}
.toc ol{list-style:none;padding:0;margin:0;}
.toc li{display:flex;align-items:baseline;margin:.35em 0;}
.toc li a{color:inherit;text-decoration:none;flex:1;display:flex;align-items:baseline;}
.toc li a .t{flex:0 1 auto;}
.toc li a .dots{flex:1;border-bottom:1px dotted #999;margin:0 .4em;transform:translateY(-.25em);}
.toc li a::after{content:target-counter(attr(href), page);font-variant-numeric:tabular-nums;}
.toc li.sub{margin-left:1.2em;font-size:.92em;color:#444;}
.chapter{break-before:page;}
.chapter:first-of-type{page:chapter-start;}
.chapter > header{page:chapter-start;}
.chapter h1{font-family:${d.heading};color:var(--primary);font-size:${style === 'moderno' ? '22pt' : '20pt'};line-height:1.2;margin:0 0 .3em;string-set:chapter content(text);}
.chapter .kicker{font-family:${d.heading};color:var(--accent);text-transform:uppercase;letter-spacing:.12em;font-size:8.5pt;margin:0 0 .4em;}
.chapter .objective{font-style:italic;color:#444;margin:0 0 1.6em;padding-bottom:1em;border-bottom:1px solid #ddd;}
h2{font-family:${d.heading};color:var(--primary);font-size:13.5pt;margin:1.6em 0 .5em;break-after:avoid;}
h3{font-family:${d.heading};font-size:11.5pt;margin:1.3em 0 .4em;break-after:avoid;}
h4{font-size:10.5pt;margin:1.1em 0 .3em;break-after:avoid;}
p{margin:0 0 .75em;orphans:3;widows:3;text-align:${style === 'clasico' ? 'justify' : 'left'};hyphens:auto;}
ul,ol{margin:0 0 .9em;padding-left:1.4em;}
li{margin:.2em 0;}
blockquote{margin:1em 0;padding:.7em 1em;background:#f4f1ec;border-left:4px solid var(--accent);break-inside:avoid;}
blockquote p:last-child{margin-bottom:0;}
table{border-collapse:collapse;width:100%;margin:.8em 0 1.1em;font-size:.92em;break-inside:avoid;}
th,td{border:1px solid #ccc;padding:.35em .5em;text-align:left;vertical-align:top;}
th{background:var(--primary);color:#fff;font-weight:600;}
tr:nth-child(even) td{background:#f7f7f7;}
code{font-family:inherit;background:#f0f0f0;padding:0 .2em;}
input[type=checkbox]{appearance:none;-webkit-appearance:none;width:.9em;height:.9em;border:1.4px solid #333;border-radius:2px;margin:0 .45em 0 -1.3em;vertical-align:-.1em;}
li:has(> input[type=checkbox]){list-style:none;}
sup.ref{font-size:.7em;line-height:0;}
sup.ref a{color:var(--accent);text-decoration:none;}
a{color:var(--primary);}
.sources{break-before:page;}
.sources h1{font-family:${d.heading};color:var(--primary);font-size:18pt;string-set:chapter content(text);}
.sources ol{font-size:8.5pt;padding-left:1.6em;}
.sources li{margin:.35em 0;word-break:break-word;}
.colophon{break-before:page;font-size:8.5pt;color:#555;}
`;
}

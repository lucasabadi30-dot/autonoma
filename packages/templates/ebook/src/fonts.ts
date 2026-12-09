import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

interface Face {
  family: string;
  pkg: string;
  file: string;
  weight: number;
  style: 'normal' | 'italic';
}

// All OFL-1.1 (@fontsource). Embedded as data URLs so Chromium embeds them in the PDF
// without network access.
const FACES: Face[] = [
  {
    family: 'Lora',
    pkg: '@fontsource/lora',
    file: 'lora-latin-400-normal.woff2',
    weight: 400,
    style: 'normal',
  },
  {
    family: 'Lora',
    pkg: '@fontsource/lora',
    file: 'lora-latin-400-italic.woff2',
    weight: 400,
    style: 'italic',
  },
  {
    family: 'Lora',
    pkg: '@fontsource/lora',
    file: 'lora-latin-700-normal.woff2',
    weight: 700,
    style: 'normal',
  },
  {
    family: 'Lora',
    pkg: '@fontsource/lora',
    file: 'lora-latin-700-italic.woff2',
    weight: 700,
    style: 'italic',
  },
  {
    family: 'Inter',
    pkg: '@fontsource/inter',
    file: 'inter-latin-400-normal.woff2',
    weight: 400,
    style: 'normal',
  },
  {
    family: 'Inter',
    pkg: '@fontsource/inter',
    file: 'inter-latin-400-italic.woff2',
    weight: 400,
    style: 'italic',
  },
  {
    family: 'Inter',
    pkg: '@fontsource/inter',
    file: 'inter-latin-600-normal.woff2',
    weight: 600,
    style: 'normal',
  },
  {
    family: 'Inter',
    pkg: '@fontsource/inter',
    file: 'inter-latin-700-normal.woff2',
    weight: 700,
    style: 'normal',
  },
  {
    family: 'Montserrat',
    pkg: '@fontsource/montserrat',
    file: 'montserrat-latin-700-normal.woff2',
    weight: 700,
    style: 'normal',
  },
  {
    family: 'Montserrat',
    pkg: '@fontsource/montserrat',
    file: 'montserrat-latin-800-normal.woff2',
    weight: 800,
    style: 'normal',
  },
];

export const FONT_LICENSE = 'OFL-1.1';

let cached: string | undefined;

export function fontFaceCss(): string {
  if (cached) return cached;
  cached = FACES.map((f) => {
    const path = require.resolve(`${f.pkg}/files/${f.file}`);
    const b64 = readFileSync(path).toString('base64');
    return `@font-face{font-family:'${f.family}';font-style:${f.style};font-weight:${f.weight};font-display:block;src:url(data:font/woff2;base64,${b64}) format('woff2');}`;
  }).join('\n');
  return cached;
}

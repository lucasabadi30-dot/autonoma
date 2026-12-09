import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { SAMPLE_IDENTITY } from './fixtures.js';
import { BrandIdentity, contrast, paletteIssues } from './identity.js';
import { buildBrandKit } from './kit.js';
import { FONT_FAMILIES, MARK_SHAPES } from './identity.js';
import { bannerSvg, logoSvg, markSvg } from './logo.js';
const MARK_SHAPES_FOR_TEST = MARK_SHAPES;
import { decideBrand } from './rule.js';

const png = (b: Uint8Array) => ({
  sig: Buffer.from(b.subarray(0, 8)).toString('hex'),
  w: Buffer.from(b).readUInt32BE(16),
  h: Buffer.from(b).readUInt32BE(20),
});

describe('identity', () => {
  it('validates and normalizes colors', () => {
    const id = BrandIdentity.parse({
      ...SAMPLE_IDENTITY,
      palette: { ...SAMPLE_IDENTITY.palette, primary: '#1F4E5F' },
    });
    expect(id.palette.primary).toBe('#1f4e5f');
    expect(() => BrandIdentity.parse({ ...SAMPLE_IDENTITY, name: '<script>' })).toThrow();
    expect(() =>
      BrandIdentity.parse({ ...SAMPLE_IDENTITY, fonts: { heading: 'Comic Sans', body: 'Inter' } }),
    ).toThrow();
  });

  it('computes WCAG contrast and flags illegible palettes', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 0);
    expect(paletteIssues(SAMPLE_IDENTITY.palette)).toEqual([]);
    const bad = { ...SAMPLE_IDENTITY.palette, text: '#cccccc', accent: '#f5f5f0' };
    expect(paletteIssues(bad).join(' ')).toMatch(/text: contrast .* accent: contrast/);
  });
});

describe('rule 13.1', () => {
  const base = {
    projected_products: 1,
    audience_distinct: false,
    active_brands: 2,
    max_active_brands: 4,
  };
  const fit = (id: string, fits: boolean, score: number) => ({
    brand_id: id,
    fits,
    score,
    reason: 'r',
  });

  it('reuses the best fitting brand', () => {
    expect(decideBrand({ ...base, fits: [fit('a', true, 6), fit('b', true, 9)] })).toMatchObject({
      action: 'reuse',
      brand_id: 'b',
    });
  });
  it('creates the first brand', () => {
    expect(decideBrand({ ...base, active_brands: 0, fits: [] }).action).toBe('create');
  });
  it('creates only when no fit and (≥ 3 products or distinct audience), below the limit', () => {
    const none = [fit('a', false, 4), fit('b', false, 2)];
    expect(decideBrand({ ...base, fits: none })).toMatchObject({ action: 'reuse', brand_id: 'a' });
    expect(decideBrand({ ...base, fits: none, projected_products: 3 }).action).toBe('create');
    expect(decideBrand({ ...base, fits: none, audience_distinct: true }).action).toBe('create');
    expect(
      decideBrand({ ...base, fits: none, projected_products: 5, active_brands: 4 }),
    ).toMatchObject({ action: 'reuse', brand_id: 'a', reason: expect.stringMatching(/máximo 4/) });
  });
});

describe('logo and kit', () => {
  it('draws every mark shape as outlines (no text, no external refs)', () => {
    for (const shape of MARK_SHAPES_FOR_TEST) {
      const svg = markSvg({ ...SAMPLE_IDENTITY, mark: { shape, initials: 'Ñ' } });
      expect(svg).toMatch(/^<svg [^>]*viewBox="0 0 100 100"/);
      expect(svg).not.toMatch(/<text|href|<script|NaN|Infinity/);
    }
    const l = logoSvg(SAMPLE_IDENTITY, 'light');
    expect(l.width).toBeGreaterThan(300);
    expect(l.svg).toContain('fill="#1d2327"');
  });

  it('lays out every font family without broken outlines', () => {
    for (const heading of FONT_FAMILIES)
      for (const shape of MARK_SHAPES_FOR_TEST) {
        const id = {
          ...SAMPLE_IDENTITY,
          fonts: { heading, body: heading },
          mark: { shape, initials: 'ÁÑ' },
        };
        expect(logoSvg(id, 'light').svg).not.toMatch(/NaN|Infinity/);
        expect(bannerSvg(id, 1920, 1080)).not.toMatch(/NaN|Infinity/);
      }
  });

  it('builds the full kit with valid PNG sizes and a zip', () => {
    const kit = buildBrandKit(SAMPLE_IDENTITY, 'ejemplo.com');
    const names = [...kit.files.keys()].sort();
    expect(names).toEqual([
      'LEEME.txt',
      'guia-de-marca.html',
      'identidad.json',
      'logo/isotipo-512.png',
      'logo/isotipo.svg',
      'logo/logo-claro-1200.png',
      'logo/logo-claro.svg',
      'logo/logo-oscuro-1200.png',
      'logo/logo-oscuro.svg',
      'redes/perfil-1080.png',
      'redes/portada-1920x1080.png',
      'web/apple-touch-icon-180.png',
      'web/favicon-32.png',
      'web/favicon.svg',
    ]);
    const sizes = Object.fromEntries(
      names.filter((n) => n.endsWith('.png')).map((n) => [n, png(kit.files.get(n)!)]),
    );
    for (const s of Object.values(sizes)) expect(s.sig).toBe('89504e470d0a1a0a');
    expect(sizes['redes/perfil-1080.png']).toMatchObject({ w: 1080, h: 1080 });
    expect(sizes['redes/portada-1920x1080.png']).toMatchObject({ w: 1920, h: 1080 });
    expect(sizes['web/favicon-32.png']).toMatchObject({ w: 32, h: 32 });
    const guide = Buffer.from(kit.files.get('guia-de-marca.html')!).toString();
    expect(guide).toContain('cuentas-claras.ejemplo.com');
    expect(guide).not.toMatch(/<script|https?:\/\/(?!www\.w3\.org\/2000\/svg")/);
    expect(Object.keys(unzipSync(kit.zip))).toHaveLength(14);
  });

  it('escapes text in the guide', () => {
    const kit = buildBrandKit(
      { ...SAMPLE_IDENTITY, tagline: 'Plata <b>clara</b> & "simple"' },
      null,
    );
    const guide = Buffer.from(kit.files.get('guia-de-marca.html')!).toString();
    expect(guide).toContain('Plata &lt;b&gt;clara&lt;/b&gt; &amp; &quot;simple&quot;');
  });
});

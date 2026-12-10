import { describe, expect, it } from 'vitest';
import { fabricatedClaims } from '@autonoma/shared';
import { ProductOutline } from '@autonoma/product-spec';
import { adCopies, clip } from './ad-creatives.js';

const S = '0190a3c4-1111-7000-8000-000000000001';
const chapters = (n: number, words: number) =>
  Array.from({ length: n }, (_, i) => ({
    title: `Capítulo ${i + 1}`,
    objective: 'Que puedas planificar la semana.',
    sections: [
      {
        title: 'Parte',
        brief: 'Explicar paso a paso con ejemplos de precios en ARS.',
        target_words: words,
        source_ids: [S],
      },
    ],
  }));

const valid = {
  name: 'Menú semanal económico',
  slug: 'menu-semanal-economico',
  promise: 'Armar el menú de la semana en 30 minutos y gastar menos en el súper.',
  avatar: 'Madres y padres que trabajan, en AMBA, que cocinan para 3–4 personas.',
  not_for: ['Personas con indicaciones médicas de dieta'],
  style: 'clasico' as const,
  components: [
    {
      key: 'ebook',
      kind: 'ebook' as const,
      offer: 'main' as const,
      title: 'Menú semanal económico',
      value_note: 'El método completo con 40 recetas base.',
      chapters: chapters(10, 1200),
    },
    {
      key: 'plan-30',
      kind: 'calendar' as const,
      offer: 'bump' as const,
      title: 'Plan de 30 días',
      value_note: 'Un plan diario listo para imprimir y tachar.',
      calendar: {
        title: 'Plan de 30 días',
        howTo: ['Imprimilo'],
        days: [{ label: 'Día 1', title: 'Compras', tasks: ['Lista'] }],
      },
    },
  ],
  bump_pitch: 'Sumá el plan de 30 días imprimible para no pensar qué cocinar cada día.',
};

describe('ad copies', () => {
  const outline = ProductOutline.parse(valid);

  it('builds three angles from the outline only, within Meta lengths', () => {
    const c = adCopies(outline);
    expect(c.map((x) => x.layout)).toEqual(['promise', 'contents', 'audience']);
    for (const x of c) {
      expect(x.headline.length).toBeLessThanOrEqual(40);
      expect(x.hook.length).toBeLessThanOrEqual(80);
      expect(fabricatedClaims([x.hook, x.primaryText].join('\n'))).toEqual([]);
    }
    expect(c[0]!.primaryText).toContain(outline.promise);
  });

  it('refuses invented claims in the outline text', () => {
    const bad = ProductOutline.parse({
      ...valid,
      promise: 'Resultados garantizados: vas a gastar menos en el súper desde la primera semana.',
    });
    expect(() => adCopies(bad)).toThrow(/invented claims/);
    expect(fabricatedClaims('Más de 1000 clientes felices ya lo usan.')).not.toEqual([]);
  });

  it('clips at a word boundary', () => {
    expect(clip('uno dos tres cuatro', 10)).toBe('uno dos…');
    expect(clip('corto', 10)).toBe('corto');
  });
});

import { describe, expect, it } from 'vitest';
import { estimatedPages, ProductOutline, sectionKey, type EbookComponent } from './index.js';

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

describe('ProductOutline', () => {
  it('accepts a main ebook plus one bump', () => {
    const o = ProductOutline.parse(valid);
    expect(estimatedPages(o.components[0] as EbookComponent, 'clasico')).toBe(46);
  });

  it('requires exactly one main ebook and exactly one bump that is not the main ebook', () => {
    expect(() =>
      ProductOutline.parse({
        ...valid,
        components: [valid.components[1], { ...valid.components[1], key: 'otro' }],
      }),
    ).toThrow(/main ebook/);
    expect(() =>
      ProductOutline.parse({
        ...valid,
        components: [valid.components[0], { ...valid.components[1], offer: 'main' }],
      }),
    ).toThrow(/exactly one component must have offer/);
  });

  it('requires a justification to lower the page target', () => {
    expect(() => ProductOutline.parse({ ...valid, min_useful_pages: 25 })).toThrow(
      /pages_justification/,
    );
  });

  it('rejects disallowed spreadsheet formulas inside the outline', () => {
    const sheet = {
      key: 'planilla',
      kind: 'spreadsheet' as const,
      offer: 'main' as const,
      title: 'Planilla',
      value_note: 'Control de gastos semanal con totales.',
      sheet: {
        title: 'Gastos',
        instructions: ['Cargá los gastos'],
        tables: [
          {
            name: 'Gastos',
            title: 'Gastos',
            rows: 10,
            columns: [{ key: 'x', header: 'X', type: 'number', formula: 'WEBSERVICE("http://x")' }],
          },
        ],
      },
    };
    expect(() =>
      ProductOutline.parse({ ...valid, components: [...valid.components, sheet] }),
    ).toThrow(/not allowed/);
  });

  it('builds stable section keys', () => {
    expect(sectionKey('ebook', 0, 9)).toBe('ebook/c01-s10');
  });
});

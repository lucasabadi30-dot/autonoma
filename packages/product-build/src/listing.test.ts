import { describe, expect, it } from 'vitest';
import { fabricatedClaims } from '@autonoma/shared';
import { ProductOutline } from '@autonoma/product-spec';
import { listingDoc } from './listing.js';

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

describe('Shopify listing page', () => {
  it('builds the page from the outline: promise, contents, audience, delivery and disclaimers', () => {
    const o = ProductOutline.parse({
      ...valid,
      avatar: `${valid.avatar} <script>alert(1)</script>`,
    });
    const doc = listingDoc(o, ['Contenido informativo, no reemplaza asesoramiento profesional.']);
    expect(doc.title).toBe('Menú semanal económico');
    expect(doc.html).toContain('Qué incluye');
    expect(doc.html).toContain('Capítulo 10');
    expect(doc.html).toContain('Opcional: Plan de 30 días');
    expect(doc.html).toContain('no viene marcado por defecto');
    expect(doc.html).toContain('No es para vos si');
    expect(doc.html).toContain('no reemplaza asesoramiento profesional');
    expect(doc.html).not.toContain('<script>');
    expect(doc.html).not.toMatch(/testimoni|reseña/i);
    expect(fabricatedClaims(doc.text)).toEqual([]);
    expect(doc.seoDescription.length).toBeLessThanOrEqual(155);
  });
});

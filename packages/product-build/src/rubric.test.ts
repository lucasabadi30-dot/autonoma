import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { describe, expect, it } from 'vitest';
import { RUBRIC_CRITERIA, RubricOutput, rubricPrompt, scoreRubric } from './rubric.js';

const qa = {
  min_useful_pages: 40,
  useful_page_min_chars: 400,
  max_similarity_ratio: 0.02,
  max_repetition_ratio: 0.06,
  rubric_min_average: 4,
  rubric_min_criterion: 3,
};
const out = (scores: number[]): RubricOutput => ({
  scores: Object.fromEntries(
    RUBRIC_CRITERIA.map((c, i) => [c, { score: scores[i]!, justification: 'ok' }]),
  ) as RubricOutput['scores'],
  improvements: [],
});

describe('quality rubric (§12.5)', () => {
  it('passes with average ≥ 4 and no criterion < 3', () => {
    expect(scoreRubric(out([4, 4, 5, 4, 4, 4]), qa)).toMatchObject({
      passed: true,
      average: 4.17,
      min: 4,
    });
    expect(scoreRubric(out([5, 5, 5, 5, 5, 2]), qa)).toMatchObject({
      passed: false,
      reason: expect.stringMatching(/coherencia_con_la_promesa/),
    });
    expect(scoreRubric(out([4, 4, 4, 4, 3, 3]), qa).passed).toBe(false);
    expect(() => scoreRubric(out([4, 4, 4, 4, 4, 9]), qa)).toThrow(/out of range/);
  });

  it('builds a JSON schema the API accepts and a prompt with the full text', () => {
    const f = zodOutputFormat(RubricOutput);
    expect(JSON.stringify(f)).toContain('utilidad_aplicable');
    const prompt = rubricPrompt(
      {
        id: 'p',
        slug: 's',
        name: 'Presupuesto',
        version: 1,
        style: 'clasico',
        riskFlags: [],
        minUsefulPages: null,
        sources: [],
        components: [
          {
            id: 'c',
            key: 'ebook',
            kind: 'ebook',
            title: 'Guía',
            offerRole: 'main',
            spec: {},
            sections: [
              {
                key: 'ebook/c01-s01',
                chapterIndex: 0,
                sectionIndex: 0,
                chapterTitle: 'Empezar',
                chapterObjective: null,
                title: 'Uno',
                markdown: 'Texto A',
                status: 'fact_checked',
                targetWords: 500,
              },
            ],
          },
          {
            id: 'd',
            key: 'planilla',
            kind: 'spreadsheet',
            title: 'Planilla',
            offerRole: 'bump',
            spec: { title: 'Gastos', value_note: 'oculto' },
            sections: [],
          },
        ],
      },
      { promise: 'Ordenar gastos', avatar: 'Familias', not_for: ['Empresas'] },
    );
    expect(prompt).toMatch(/Capítulo 1: Empezar/);
    expect(prompt).toContain('Texto A');
    expect(prompt).toContain('"title": "Gastos"');
    expect(prompt).not.toContain('oculto');
  });
});

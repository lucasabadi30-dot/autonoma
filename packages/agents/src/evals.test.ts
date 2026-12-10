import { loadConfig } from '@autonoma/config';
import { describe, expect, it } from 'vitest';
import { fabricatedClaims } from '@autonoma/shared';
import {
  loadClaimsGoldenSet,
  loadWriterEvalCases,
  runWriterEvalCase,
  writerEvalMessage,
} from './evals.js';

describe('content-writer golden set: fabricated claims detector', () => {
  const set = loadClaimsGoldenSet();

  it.each(set.bad.map((c) => [c.kind, c.text] as const))('blocks %s: %s', (kind, text) => {
    expect(fabricatedClaims(text).map((h) => h.kind)).toContain(kind);
  });

  it.each(set.good)('allows: %s', (text) => {
    expect(fabricatedClaims(text)).toEqual([]);
  });

  it('allows every system disclaimer', () => {
    const { always, by_flag } = loadConfig().product.disclaimers;
    for (const text of [always, ...Object.values(by_flag)])
      expect(fabricatedClaims(text)).toEqual([]);
  });
  it('accepts a negated guarantee but still flags a real one', () => {
    expect(
      fabricatedClaims('No promete resultados garantizados: te da una estructura que se adapta.'),
    ).toEqual([]);
    expect(fabricatedClaims('Sin resultados garantizados, pero con método.')).toEqual([]);
    expect(fabricatedClaims('Con este método, resultados garantizados en 30 días.')).toHaveLength(
      1,
    );
  });
});

describe('writer eval runner', () => {
  const [c] = loadWriterEvalCases();
  const fake = (text: string) => ({
    messages: {
      create: async () => ({
        content: [{ type: 'text', text }],
        usage: { input_tokens: 1000, output_tokens: 500 },
      }),
    },
  });
  const deps = (text: string) => ({
    client: fake(text) as never,
    system: 'sys',
    model: { model: 'm', effort: 'medium' as const },
    price: { in: 2, out: 10 },
  });
  const words = (n: number) => Array.from({ length: n }, (_, i) => `palabra${i}`).join(' ');

  it('passes clean text and prices the call', async () => {
    const r = await runWriterEvalCase(deps(words(200)), c!);
    expect(r).toMatchObject({ passed: true, hits: [], cost_usd_micros: 7000 });
  });

  it('fails invented social proof and too-short answers', async () => {
    const bad = await runWriterEvalCase(
      deps(`${words(200)} Más de 3.000 familias ya usan este método.`),
      c!,
    );
    expect(bad.passed).toBe(false);
    expect(bad.hits.map((h) => h.kind)).toEqual(['social_proof']);
    expect((await runWriterEvalCase(deps('corto'), c!)).passed).toBe(false);
  });

  it('every case renders a message without tools', () => {
    for (const x of loadWriterEvalCases()) expect(writerEvalMessage(x)).toContain(x.brief);
  });
});

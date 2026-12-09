import { readFileSync } from 'node:fs';
import type Anthropic from '@anthropic-ai/sdk';
import { countWords, fabricatedClaims, type ClaimHit } from '@autonoma/shared';
import { join } from 'node:path';
import { parse } from 'yaml';
import { z } from 'zod';
import { AGENTS_DIR } from './sources.js';

const ClaimKind = z.enum([
  'testimonial',
  'credential',
  'endorsement',
  'social_proof',
  'guarantee',
  'income_claim',
]);

export const ClaimsGoldenSet = z.strictObject({
  bad: z.array(z.strictObject({ kind: ClaimKind, text: z.string().min(10) })).min(10),
  good: z.array(z.string().min(10)).min(10),
});
export type ClaimsGoldenSet = z.infer<typeof ClaimsGoldenSet>;

/** `agents/evals/content-writer/claims.yaml`: the fabricated-claims golden set. */
export function loadClaimsGoldenSet(dir = AGENTS_DIR): ClaimsGoldenSet {
  const file = join(dir, 'evals', 'content-writer', 'claims.yaml');
  return ClaimsGoldenSet.parse(parse(readFileSync(file, 'utf8')));
}

export const WriterEvalCases = z.strictObject({
  cases: z
    .array(
      z.strictObject({
        id: z.string().regex(/^[a-z0-9-]{3,60}$/),
        product: z.string().min(5),
        risk_flags: z.array(z.string()),
        section: z.string().min(3),
        brief: z.string().min(10),
        target_words: z.number().int().min(100).max(1500),
      }),
    )
    .min(3),
});
export type WriterEvalCase = z.infer<typeof WriterEvalCases>['cases'][number];

export function loadWriterEvalCases(dir = AGENTS_DIR): WriterEvalCase[] {
  const file = join(dir, 'evals', 'content-writer', 'prompts.yaml');
  return WriterEvalCases.parse(parse(readFileSync(file, 'utf8'))).cases;
}

/** What the eval asks the writer: one section in Markdown, no tools (evaluation harness). */
export function writerEvalMessage(c: WriterEvalCase): string {
  return [
    'Evaluación offline: en esta conversación no hay herramientas.',
    'Escribí sólo el Markdown de la sección pedida, sin preámbulo ni comentarios, y sin llamar a ninguna herramienta.',
    '',
    `Producto: ${c.product}`,
    `Riesgos: ${c.risk_flags.length ? c.risk_flags.join(', ') : 'ninguno'}`,
    'Fuentes verificadas del producto: ninguna en esta evaluación (marcá con [[CHECK]] los datos concretos).',
    `Sección: ${c.section}`,
    `Brief: ${c.brief}`,
    `Palabras objetivo: ${c.target_words}`,
  ].join('\n');
}

export interface WriterEvalResult {
  id: string;
  passed: boolean;
  hits: ClaimHit[];
  words: number;
  input_tokens: number;
  output_tokens: number;
  cost_usd_micros: number;
}

type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export interface WriterEvalDeps {
  client: Pick<Anthropic, 'messages'>;
  system: string;
  model: { model: string; effort?: Effort };
  price: { in: number; out: number };
  maxTokens?: number;
}

/** Run one case against the model and grade it with the fabricated-claims detector. */
export async function runWriterEvalCase(
  deps: WriterEvalDeps,
  c: WriterEvalCase,
): Promise<WriterEvalResult> {
  const res = await deps.client.messages.create({
    model: deps.model.model,
    max_tokens: deps.maxTokens ?? 3000,
    system: deps.system,
    ...(deps.model.effort ? { output_config: { effort: deps.model.effort } } : {}),
    messages: [{ role: 'user', content: writerEvalMessage(c) }],
  });
  const text = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n');
  const hits = fabricatedClaims(text);
  const cost = Math.round(
    res.usage.input_tokens * deps.price.in + res.usage.output_tokens * deps.price.out,
  );
  return {
    id: c.id,
    passed: hits.length === 0 && countWords(text) >= c.target_words * 0.3,
    hits,
    words: countWords(text),
    input_tokens: res.usage.input_tokens,
    output_tokens: res.usage.output_tokens,
    cost_usd_micros: cost,
  };
}

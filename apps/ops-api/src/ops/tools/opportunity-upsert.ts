import { z } from 'zod';
import type { Scoring } from '@autonoma/config';
import { newId } from '@autonoma/shared';
import { defineTool, ToolInputError } from '../types.js';
import { RunRef } from './research-save-findings.js';

const Slug = z.string().regex(/^[a-z0-9][a-z0-9-]{1,78}[a-z0-9]$/, 'kebab-case slug');

const Evidence = z.strictObject({
  summary: z.string().min(30).max(2000),
  finding_ids: z.array(z.uuid()).max(30).default([]),
});

const Score = z.strictObject({
  value: z
    .number()
    .min(0)
    .max(10)
    .describe('0–10. En dimensiones inversas, el NIVEL de lo malo (saturación, riesgo, costo).'),
  justification: z.string().min(30).max(1200),
  finding_ids: z.array(z.uuid()).max(20).default([]),
});

export interface ScoredDimension {
  value: number;
  effective: number;
  weight: number;
  inverse: boolean;
  justification: string;
  finding_ids: string[];
}

/** §10.7: total = Σ weight × effective / 10, where effective = inverse ? 10 − value : value. */
export function computeScores(
  scoring: Scoring,
  scores: Record<string, z.infer<typeof Score>>,
): { dims: Record<string, ScoredDimension>; total: number } {
  const want = Object.keys(scoring.dimensions).sort();
  const got = Object.keys(scores).sort();
  const missing = want.filter((d) => !got.includes(d));
  const extra = got.filter((d) => !want.includes(d));
  if (missing.length || extra.length)
    throw new ToolInputError(
      `scores must cover exactly: ${want.join(', ')}` +
        (missing.length ? ` (missing ${missing.join(', ')})` : '') +
        (extra.length ? ` (unknown ${extra.join(', ')})` : ''),
    );
  const dims: Record<string, ScoredDimension> = {};
  let total = 0;
  for (const [name, d] of Object.entries(scoring.dimensions)) {
    const s = scores[name]!;
    const effective = d.inverse ? 10 - s.value : s.value;
    total += (d.weight * effective) / 10;
    dims[name] = {
      value: s.value,
      effective,
      weight: d.weight,
      inverse: d.inverse ?? false,
      justification: s.justification,
      finding_ids: [...new Set(s.finding_ids)],
    };
  }
  return { dims, total: Math.round(total * 100) / 100 };
}

interface FindingRow {
  id: string;
  market: string;
  source_ids: string[];
}

export const opportunityUpsert = defineTool({
  name: 'opportunity_upsert',
  description:
    'Crea o actualiza una oportunidad puntuada con la rúbrica (todas las dimensiones de scoring.yaml, cada una con justificación y hallazgos). ' +
    'El total y si supera el umbral los calcula el sistema. Sólo cuentan hallazgos con fuente verificada.',
  effect: 'internal',
  input: z.strictObject({
    key: Slug.describe('Identificador estable de la oportunidad (repetirlo la actualiza).'),
    research_run_ref: RunRef.optional(),
    niche: z.strictObject({
      slug: Slug,
      name: z.string().min(3).max(120),
      description: z.string().min(10).max(1000).optional(),
    }),
    title: z.string().min(5).max(200),
    thesis_md: z.string().min(100).max(6000),
    us_evidence: Evidence,
    ar_evidence: Evidence,
    proposed_format: z.strictObject({
      main: z.string().min(5).max(300),
      bonuses: z.array(z.string().min(3).max(200)).max(5).default([]),
      notes: z.string().max(1000).optional(),
    }),
    price_hypothesis_ars: z.int().min(1000).max(1_000_000).optional(),
    scores: z.record(z.string(), Score),
    risk_flags: z
      .array(z.string().regex(/^[a-z][a-z_]{2,40}$/))
      .max(10)
      .default([]),
  }),
  handler: async (ctx, input) => {
    const scoring = ctx.services.scoring;
    const { dims, total } = computeScores(scoring, input.scores);

    const allIds = [
      ...new Set([
        ...input.us_evidence.finding_ids,
        ...input.ar_evidence.finding_ids,
        ...Object.values(dims).flatMap((d) => d.finding_ids),
      ]),
    ];
    // Only findings backed by at least one verified source count as evidence.
    const rows = await ctx.sql<FindingRow[]>`
      select f.id::text, f.market, f.source_ids::text[] as source_ids
      from research_findings f
      where f.id = any(${allIds}::uuid[])
        and exists (select 1 from sources s
                    where s.id = any(f.source_ids) and s.verify_status = 'verified')`;
    const valid = new Map(rows.map((r) => [r.id, r]));
    const unknown = allIds.filter((id) => !valid.has(id));
    if (unknown.length)
      throw new ToolInputError(
        `finding_ids not found or without a verified source: ${unknown.slice(0, 5).join(', ')}`,
      );
    for (const [name, d] of Object.entries(scoring.dimensions)) {
      const min = d.min_findings ?? 0;
      const ids = dims[name]!.finding_ids.filter(
        (id) => !d.evidence_market || valid.get(id)?.market === d.evidence_market,
      );
      if (ids.length < min)
        throw new ToolInputError(
          `${name} needs at least ${min} finding(s)${d.evidence_market ? ` from ${d.evidence_market}` : ''} ` +
            `with a verified source (${d.min_evidence ?? ''}); got ${ids.length}`,
        );
    }

    let researchRunId: string | null = null;
    if (input.research_run_ref) {
      const [r] = await ctx.sql<{ id: string }[]>`
        select id from research_runs where run_ref = ${input.research_run_ref}`;
      if (!r) throw new ToolInputError(`unknown research_run_ref ${input.research_run_ref}`);
      researchRunId = r.id;
    }

    await ctx.sql`
      insert into niches (id, slug, name, description)
      values (${newId()}, ${input.niche.slug}, ${input.niche.name}, ${input.niche.description ?? null})
      on conflict (slug) do nothing`;
    const [niche] = await ctx.sql<{ id: string }[]>`
      select id from niches where slug = ${input.niche.slug}`;

    const [existing] = await ctx.sql<{ id: string; status: string }[]>`
      select id, status from opportunities where key = ${input.key}`;
    if (existing && existing.status !== 'scored')
      throw new ToolInputError(
        `opportunity ${input.key} is ${existing.status}; it can no longer be rescored`,
      );

    const sourceIds = [...new Set(rows.flatMap((r) => r.source_ids))];
    const blocking = input.risk_flags.filter((f) => scoring.blocking_risk_flags.includes(f));
    const meetsThreshold = total >= scoring.approval_threshold && blocking.length === 0;
    const priceCents =
      input.price_hypothesis_ars === undefined ? null : BigInt(input.price_hypothesis_ars) * 100n;
    const id = existing?.id ?? newId();
    await ctx.sql`
      insert into opportunities (id, key, research_run_id, finding_ids, niche_id, title, thesis_md,
                                 us_evidence, ar_evidence, proposed_format, price_hypothesis_cents,
                                 scores, total_score, risk_flags, status, source_ids)
      values (${id}, ${input.key}, ${researchRunId}, ${allIds}, ${niche!.id}, ${input.title}, ${input.thesis_md},
              ${ctx.sql.json(input.us_evidence as never)}, ${ctx.sql.json(input.ar_evidence as never)},
              ${ctx.sql.json(input.proposed_format as never)}, ${priceCents},
              ${ctx.sql.json(dims as never)}, ${total}, ${input.risk_flags}, 'scored', ${sourceIds})
      on conflict (key) where key is not null do update set
        research_run_id = coalesce(excluded.research_run_id, opportunities.research_run_id),
        finding_ids = excluded.finding_ids, niche_id = excluded.niche_id, title = excluded.title,
        thesis_md = excluded.thesis_md, us_evidence = excluded.us_evidence,
        ar_evidence = excluded.ar_evidence, proposed_format = excluded.proposed_format,
        price_hypothesis_cents = excluded.price_hypothesis_cents, scores = excluded.scores,
        total_score = excluded.total_score, risk_flags = excluded.risk_flags,
        source_ids = excluded.source_ids
      where opportunities.status = 'scored'`;
    const [after] = await ctx.sql<{ id: string; total_score: string }[]>`
      select id, total_score::text from opportunities where key = ${input.key}`;
    return {
      data: {
        opportunity_id: after?.id,
        key: input.key,
        total_score: total,
        approval_threshold: scoring.approval_threshold,
        meets_threshold: meetsThreshold,
        blocking_risk_flags: blocking,
        sources: sourceIds.length,
      },
      verified: after !== undefined && Number(after.total_score) === total,
      verification: 'read back opportunities row by key and compared total_score',
    };
  },
});

import { z } from 'zod';
import { defineTool } from '../types.js';

const Collection = z.enum(['learnings', 'decisions', 'findings']);

interface Hit {
  kind: string;
  id: string;
  title: string;
  snippet: string;
  rank: number;
  created_at: Date;
}

/**
 * ADR-0005 §7: full-text search (Postgres `spanish` config) until an embedding
 * provider is verified. Returns compact hits with semantic ids.
 */
export const memorySearch = defineTool({
  name: 'memory_search',
  description:
    'Busca en la memoria del negocio (aprendizajes activos, decisiones y hallazgos de investigación) por texto. ' +
    'Devuelve resultados compactos con id y tipo. Usalo antes de decidir.',
  effect: 'read',
  input: z.strictObject({
    query: z.string().min(2).max(300),
    scopes: z.array(Collection).min(1).default(['learnings', 'decisions', 'findings']),
    limit: z.int().min(1).max(25).default(10),
  }),
  handler: async (ctx, input) => {
    const want = new Set(input.scopes);
    const q = input.query;
    const hits = await ctx.sql<Hit[]>`
      with q as (select websearch_to_tsquery('spanish', ${q}) as tsq)
      select * from (
        select 'learning' as kind, l.id::text, l.scope || ': ' || left(l.statement, 80) as title,
               left(l.statement, 240) as snippet,
               ts_rank(to_tsvector('spanish', l.statement), q.tsq) as rank, l.created_at
        from learnings l, q
        where ${want.has('learnings')} and l.status = 'active'
          and to_tsvector('spanish', l.statement) @@ q.tsq
        union all
        select 'decision', d.id::text, d.kind || ' ' || d.subject_type, left(d.rationale_md, 240),
               ts_rank(to_tsvector('spanish', d.rationale_md), q.tsq), d.created_at
        from decisions d, q
        where ${want.has('decisions')} and to_tsvector('spanish', d.rationale_md) @@ q.tsq
        union all
        select 'finding', f.id::text, f.kind || ' [' || f.market || '] ' || f.title,
               left(f.title || ' ' || f.data::text, 240),
               ts_rank(to_tsvector('spanish', f.title || ' ' || f.data::text), q.tsq), f.created_at
        from research_findings f, q
        where ${want.has('findings')} and to_tsvector('spanish', f.title || ' ' || f.data::text) @@ q.tsq
      ) hits
      order by rank desc, created_at desc
      limit ${input.limit}`;
    return {
      data: {
        query: q,
        count: hits.length,
        hits: hits.map((h) => ({ kind: h.kind, id: h.id, title: h.title, snippet: h.snippet })),
      },
      verified: true,
      verification: 'read from learnings/decisions/research_findings',
    };
  },
});

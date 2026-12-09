import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pino from 'pino';
import { loadConfig } from '@autonoma/config';
import { createTestDatabase, type TestDatabase } from '@autonoma/db/testing';
import type { VerifyResult, VerifyStatus } from '@autonoma/integration-research';
import { newId } from '@autonoma/shared';
import { dispatch } from './dispatcher.js';
import type { ToolServices } from './services.js';
import { toolMap } from './tools/index.js';
import type { ToolContext, ToolOutcome } from './types.js';

const run = process.env.TEST_DATABASE_URL ? describe : describe.skip;

// The fake verifier decides by URL path: /ok… verified, /bad… title_mismatch, /wall… blocked.
function fakeVerify(calls: string[]) {
  return async (items: readonly { url: string; title: string }[]): Promise<VerifyResult[]> =>
    items.map(({ url }) => {
      calls.push(url);
      const path = new URL(url).pathname;
      const status: VerifyStatus = path.startsWith('/ok')
        ? 'verified'
        : path.startsWith('/bad')
          ? 'title_mismatch'
          : path.startsWith('/wall')
            ? 'blocked'
            : 'unreachable';
      return {
        url,
        status,
        httpStatus: status === 'unreachable' ? 404 : status === 'blocked' ? 403 : 200,
        fetchedTitle: status === 'title_mismatch' ? 'Otra cosa' : null,
        finalUrl: url,
        contentHash: null,
        detail: null,
      };
    });
}

run('research tools (real Postgres)', () => {
  let db: TestDatabase;
  const verifyCalls: string[] = [];
  const services: ToolServices = {
    scoring: loadConfig().scoring,
    product: loadConfig().product,
    verifySources: fakeVerify(verifyCalls),
    trends: { name: 'none', available: false, reason: 'sin acceso' },
    adIntel: { meta_ad_library_api: { available: false, reason: 'no sirve para comerciales' } },
    mercadolibre: async (query) => {
      if (query === 'caido') throw new Error('mercadolibre 503');
      return [
        {
          category_id: 'MLA1234',
          category_name: 'Agendas',
          domain_name: 'Agendas',
          path: 'Librería > Agendas',
          total_items: 4321,
          permalink: 'https://www.mercadolibre.com.ar/c/agendas',
          api_url: 'https://api.mercadolibre.com/categories/MLA1234',
        },
      ];
    },
  };
  const tools = toolMap();
  const RESEARCH = [
    'research_start_run',
    'research_list_findings',
    'research_marketplace_ar',
    'research_save_findings',
    'research_get_trends',
    'research_ad_intel',
    'research_submit_result',
  ];
  const ANALYST = [
    'opportunity_upsert',
    'opportunity_submit_result',
    'research_get_trends',
    'research_list_findings',
  ];
  const refs: Record<string, string> = {};
  const start = async (name: string, market: 'US' | 'AR', kind = 'trend_scan') => {
    const out = await dispatch(tools, researcher(), 'research_start_run', {
      idempotency_key: key(),
      market,
      kind,
    });
    if (!out.ok) throw new Error(out.error.message);
    refs[name] = (out.data as { run_ref: string }).run_ref;
    return refs[name];
  };
  let seq = 0;

  const ctx = (agent: string, scopes: string[]): ToolContext => ({
    sql: db.sql,
    caller: { agent, tokenId: '00000000-0000-7000-8000-000000000000', scopes },
    correlationId: `corr-${++seq}`,
    log: pino({ level: 'silent' }),
    now: () => new Date(),
    services,
  });
  const researcher = () => ctx('market-researcher', RESEARCH);
  const analyst = () => ctx('opportunity-analyst', ANALYST);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data = (o: ToolOutcome): any => {
    if (!o.ok) throw new Error(`${o.tool}: ${o.error.code} ${o.error.message}`);
    return o.data;
  };
  const key = () => `k-${newId()}`;

  const finding = (title: string, paths: string[], kind = 'product_seen') => ({
    kind,
    title,
    summary: `Resumen propio del hallazgo ${title} con datos concretos.`,
    data: { price: 9.99, currency: 'USD' },
    sources: paths.map((p) => ({ url: `https://example.com${p}`, title: `Página ${p}` })),
  });

  beforeAll(async () => {
    db = await createTestDatabase();
    await db.sql`insert into kill_switch (id, engaged) values (1, false)`;
    await start('us', 'US');
    await start('ar-empty', 'AR');
  });
  afterAll(async () => {
    await db?.drop();
  });

  it('saves only findings with a verified source and reports the rejected ones', async () => {
    const out = data(
      await dispatch(tools, researcher(), 'research_save_findings', {
        idempotency_key: key(),
        run_ref: refs.us,
        market: 'US',
        findings: [
          finding('Planners digitales en Etsy', ['/ok-1', '/wall-1']),
          finding('Cita inventada', ['/bad-1']),
          finding('Sólo muro anti-bot', ['/wall-2']),
          finding('Enlace roto', ['/gone-1']),
        ],
      }),
    );
    expect(out.accepted.map((a: { title: string }) => a.title)).toEqual([
      'Planners digitales en Etsy',
    ]);
    expect(out.rejected.map((r: { title: string }) => r.title)).toEqual([
      'Cita inventada',
      'Sólo muro anti-bot',
      'Enlace roto',
    ]);
    expect(out.rejected[0].sources[0]).toMatchObject({
      status: 'title_mismatch',
      page_title: 'Otra cosa',
    });
    expect(out.findings_in_run).toBe(1);
    const srcs = await db.sql`select url, verify_status from sources order by url`;
    expect(srcs.map((s) => `${new URL(s.url).pathname}:${s.verify_status}`)).toEqual([
      '/bad-1:title_mismatch',
      '/gone-1:unreachable',
      '/ok-1:verified',
      '/wall-1:blocked',
      '/wall-2:blocked',
    ]);
    // The accepted finding keeps the verified and the blocked source, nothing else.
    const [f] = await db.sql<{ n: number }[]>`
      select cardinality(source_ids) as n from research_findings where title = 'Planners digitales en Etsy'`;
    expect(f?.n).toBe(2);
  });

  it('rejects excerpts over 25 words for the whole call', async () => {
    const long = Array.from({ length: 26 }, (_, i) => `palabra${i}`).join(' ');
    const f = finding('Con extracto largo', ['/ok-2']);
    f.sources[0] = { ...f.sources[0]!, excerpt: long } as (typeof f.sources)[number];
    const out = await dispatch(tools, researcher(), 'research_save_findings', {
      idempotency_key: key(),
      run_ref: refs.us,
      market: 'US',
      findings: [f],
    });
    expect(out).toMatchObject({ ok: false, error: { code: 'invalid_input' } });
    expect(!out.ok && out.error.message).toContain('25 words');
  });

  it('reuses recently verified sources without fetching them again', async () => {
    const before = verifyCalls.length;
    data(
      await dispatch(tools, researcher(), 'research_save_findings', {
        idempotency_key: key(),
        run_ref: refs.us,
        market: 'US',
        findings: [finding('Otro hallazgo con la misma fuente', ['/ok-1'])],
      }),
    );
    expect(verifyCalls.length).toBe(before);
  });

  it('keeps runs per agent and per market', async () => {
    const other = await dispatch(
      tools,
      ctx('ceo', ['research_save_findings']),
      'research_save_findings',
      {
        idempotency_key: key(),
        run_ref: refs.us,
        market: 'US',
        findings: [finding('Intruso', ['/ok-9'])],
      },
    );
    expect(other).toMatchObject({ ok: false, error: { code: 'invalid_input' } });
    const market = await dispatch(tools, researcher(), 'research_save_findings', {
      idempotency_key: key(),
      run_ref: refs.us,
      market: 'AR',
      findings: [finding('Mercado cruzado', ['/ok-9'])],
    });
    expect(!market.ok && market.error.message).toContain('is a US run');
    const unknown = await dispatch(tools, researcher(), 'research_save_findings', {
      idempotency_key: key(),
      run_ref: 'us-20261209-trend-scan-000000',
      market: 'US',
      findings: [finding('Sin corrida', ['/ok-9'])],
    });
    expect(!unknown.ok && unknown.error.message).toContain('research_start_run first');
  });

  it('closes the run with counts from the database, then refuses more findings', async () => {
    const out = data(
      await dispatch(tools, researcher(), 'research_submit_result', {
        idempotency_key: key(),
        run_ref: refs.us,
        market: 'US',
        summary_md: 'Resumen de la corrida: planners digitales con demanda sostenida en EE.UU.',
        themes: ['planners'],
      }),
    );
    expect(out).toMatchObject({ status: 'completed', findings_with_verified_sources: 2 });
    const late = await dispatch(tools, researcher(), 'research_save_findings', {
      idempotency_key: key(),
      run_ref: refs.us,
      market: 'US',
      findings: [finding('Tarde', ['/ok-3'])],
    });
    expect(!late.ok && late.error.message).toContain('already submitted');
    const empty = await dispatch(tools, researcher(), 'research_submit_result', {
      idempotency_key: key(),
      run_ref: refs['ar-empty'],
      market: 'AR',
      summary_md: 'Una corrida que nunca guardó hallazgos no puede cerrarse como completa.',
    });
    expect(empty).toMatchObject({ ok: false, error: { code: 'invalid_input' } });
  });

  describe('opportunity_upsert', () => {
    let us: string[] = [];
    let ar: string[] = [];

    beforeAll(async () => {
      const save = async (ref: string, market: 'US' | 'AR', titles: string[]) =>
        data(
          await dispatch(tools, researcher(), 'research_save_findings', {
            idempotency_key: key(),
            run_ref: ref,
            market,
            findings: titles.map((t, i) => finding(t, [`/ok-${ref}-${i}`])),
          }),
        ).accepted.map((a: { finding_id: string }) => a.finding_id) as string[];
      us = await save(await start('us-deep', 'US', 'niche_deep_dive'), 'US', [
        'US uno',
        'US dos',
        'US tres',
      ]);
      ar = await save(await start('ar-deep', 'AR', 'niche_deep_dive'), 'AR', [
        'AR uno',
        'AR dos',
        'AR tres',
      ]);
    });

    const scores = (over: Record<string, unknown> = {}) => {
      const just = 'Justificación con evidencia concreta de los hallazgos citados.';
      return {
        ar_demand: { value: 8, justification: just, finding_ids: [ar[0], ar[1]] },
        us_market_proof: { value: 9, justification: just, finding_ids: us },
        local_competition: { value: 2, justification: just, finding_ids: [ar[2]] },
        ars_price_viability: { value: 7, justification: just, finding_ids: [ar[0]] },
        differentiation: { value: 6, justification: just },
        meta_advertisability: { value: 1, justification: just },
        expected_ad_cost: { value: 4, justification: just, finding_ids: [us[0]] },
        ai_quality_capacity: { value: 8, justification: just },
        brand_fit: { value: 5, justification: just },
        ...over,
      };
    };
    const opp = (k: string, over: Record<string, unknown> = {}) => ({
      idempotency_key: key(),
      key: k,
      research_run_ref: refs['ar-deep'],
      niche: { slug: 'planners-digitales', name: 'Planners digitales' },
      title: 'Planner digital para emprendedoras argentinas',
      thesis_md:
        'En EE.UU. los planners digitales venden de forma sostenida y en Argentina casi no hay oferta local con precios en pesos y ejemplos locales.',
      us_evidence: { summary: 'Varios vendedores en Etsy con miles de ventas.', finding_ids: us },
      ar_evidence: { summary: 'Búsquedas y conversación sin oferta local clara.', finding_ids: ar },
      proposed_format: { main: 'E-book + planner imprimible', bonuses: ['Plantilla XLSX'] },
      price_hypothesis_ars: 14_999,
      scores: scores(),
      ...over,
    });

    it('computes the weighted total in code, inverting inverse dimensions', async () => {
      const out = data(await dispatch(tools, analyst(), 'opportunity_upsert', opp('planner-ar')));
      // 20·.8 + 15·.9 + 15·(10−2)/10 + 10·.7 + 10·.6 + 10·(10−1)/10 + 10·(10−4)/10 + 5·.8 + 5·.5
      expect(out.total_score).toBe(16 + 13.5 + 12 + 7 + 6 + 9 + 6 + 4 + 2.5);
      expect(out).toMatchObject({ meets_threshold: true, blocking_risk_flags: [] });
      const [row] = await db.sql`
        select total_score::text, price_hypothesis_cents, cardinality(source_ids) as sources,
               scores->'local_competition'->>'effective' as lc
        from opportunities where key = 'planner-ar'`;
      expect(row).toMatchObject({
        total_score: '76.00',
        price_hypothesis_cents: 1_499_900n,
        lc: '8',
      });
      expect(Number(row?.sources)).toBe(6);
    });

    it('requires every rubric dimension and the minimum evidence per market', async () => {
      const s = scores();
      delete (s as Record<string, unknown>).brand_fit;
      const missing = await dispatch(
        tools,
        analyst(),
        'opportunity_upsert',
        opp('test-x1', { scores: s }),
      );
      expect(!missing.ok && missing.error.message).toContain('missing brand_fit');

      const weak = await dispatch(
        tools,
        analyst(),
        'opportunity_upsert',
        opp('test-x2', {
          scores: scores({
            ar_demand: {
              value: 9,
              justification: 'Una sola fuente argentina más una de EE.UU. no alcanzan.',
              finding_ids: [ar[0], us[0]],
            },
          }),
        }),
      );
      expect(!weak.ok && weak.error.message).toContain(
        'ar_demand needs at least 2 finding(s) from AR',
      );

      const ghost = await dispatch(
        tools,
        analyst(),
        'opportunity_upsert',
        opp('test-x3', {
          us_evidence: {
            summary: 'Un hallazgo que no existe en la base de datos.',
            finding_ids: [newId()],
          },
        }),
      );
      expect(!ghost.ok && ghost.error.message).toContain('not found or without a verified source');
    });

    it('flags blocking risks and refuses to rescore a decided opportunity', async () => {
      const flagged = data(
        await dispatch(
          tools,
          analyst(),
          'opportunity_upsert',
          opp('dieta-ar', { risk_flags: ['health_claims'] }),
        ),
      );
      expect(flagged).toMatchObject({
        meets_threshold: false,
        blocking_risk_flags: ['health_claims'],
      });
      await db.sql`update opportunities set status = 'approved' where key = 'planner-ar'`;
      const again = await dispatch(tools, analyst(), 'opportunity_upsert', opp('planner-ar'));
      expect(!again.ok && again.error.message).toContain('is approved');
    });

    it('submit checks the keys and needs a reason when there are none', async () => {
      const bad = await dispatch(tools, analyst(), 'opportunity_submit_result', {
        idempotency_key: key(),
        research_run_ref: refs['ar-deep'],
        opportunity_keys: ['planner-ar', 'nope'],
        summary_md: 'Resumen de las oportunidades puntuadas para la corrida argentina.',
      });
      expect(!bad.ok && bad.error.message).toContain('nope');
      const none = await dispatch(tools, analyst(), 'opportunity_submit_result', {
        idempotency_key: key(),
        research_run_ref: refs['ar-deep'],
        opportunity_keys: [],
        summary_md: 'Resumen de las oportunidades puntuadas para la corrida argentina.',
      });
      expect(none).toMatchObject({ ok: false, error: { code: 'invalid_input' } });
      const ok = data(
        await dispatch(tools, analyst(), 'opportunity_submit_result', {
          idempotency_key: key(),
          research_run_ref: refs['ar-deep'],
          opportunity_keys: ['planner-ar', 'dieta-ar'],
          summary_md: 'Resumen de las oportunidades puntuadas para la corrida argentina.',
        }),
      );
      expect(ok.opportunities).toHaveLength(2);
    });
  });

  it('trends: says it is unavailable and raises one alert a day', async () => {
    for (let i = 0; i < 2; i++) {
      const out = data(
        await dispatch(tools, researcher(), 'research_get_trends', {
          keywords: ['planner digital'],
          market: 'AR',
        }),
      );
      expect(out).toMatchObject({ available: false, reason: 'sin acceso', series: [] });
    }
    const alerts = await db.sql`select 1 from alerts where code = 'trends_provider_unavailable'`;
    expect(alerts).toHaveLength(1);
  });

  it('ad intel: returns manual snapshots only, and the Meta API status', async () => {
    const runId = newId();
    await db.sql`insert into research_runs (id, kind, market, status, run_ref, agent, started_at)
                 values (${runId}, 'ad_scan', 'US', 'completed', 'manual-ads-1', 'human:owner', now())`;
    await db.sql`insert into research_findings (id, research_run_id, kind, market, title, data)
                 values (${newId()}, ${runId}, 'ad_pattern', 'US', 'Planner 90 días activo',
                         ${db.sql.json({ advertisers: 4, max_age_days: 120 } as never)})`;
    const out = data(
      await dispatch(tools, researcher(), 'research_ad_intel', { query: 'planner', market: 'US' }),
    );
    expect(out.providers.meta_ad_library_api.available).toBe(false);
    expect(out.results).toHaveLength(1);
    expect(out.results[0]).toMatchObject({ title: 'Planner 90 días activo' });
  });

  it('mercado libre: category sizes, and a clear fallback when the API fails', async () => {
    const ok = data(
      await dispatch(tools, researcher(), 'research_marketplace_ar', { query: 'planner' }),
    );
    expect(ok).toMatchObject({ available: true, categories: [{ total_items: 4321 }] });
    const down = data(
      await dispatch(tools, researcher(), 'research_marketplace_ar', { query: 'caido' }),
    );
    expect(down).toMatchObject({ available: false, categories: [] });
  });

  it('start_run generates the run_ref server-side; list_findings returns ids and sources', async () => {
    expect(refs.us).toMatch(/^us-\d{8}-trend-scan-[0-9a-f]{6}$/);
    const byRun = data(
      await dispatch(tools, analyst(), 'research_list_findings', { run_ref: refs.us }),
    );
    expect(byRun.count).toBe(2);
    expect(byRun.findings[0].sources[0]).toHaveProperty('status');
    const byMarket = data(
      await dispatch(tools, analyst(), 'research_list_findings', { market: 'US' }),
    );
    // Only completed runs count when listing by market: the US trend run (2) + deep dive (3).
    expect(byMarket.findings.map((f: { market: string }) => f.market)).not.toContain('AR');
  });
});

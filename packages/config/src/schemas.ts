import { z } from 'zod';

const nonNeg = z.number().nonnegative();
const multiple = z.number().positive();

export const DefaultsSchema = z
  .strictObject({
    cadence: z.strictObject({
      max_parallel_pipelines: z.int().positive(),
      max_concurrent_tests: z.int().positive(),
      target_hours_between_launches: z.int().positive(),
      /** §13.1: each brand means a Facebook Page, a pixel and operational risk. */
      max_active_brands: z.int().positive(),
    }),
    seller: z.strictObject({
      store_name: z.string().min(1),
      contact_email: z.email(),
      address: z.string().min(5),
      regret_window_days: z.int().min(10),
      store_domain: z
        .string()
        .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/)
        .default('dumora.store'),
      meta_page_id: z
        .string()
        .regex(/^[0-9]{5,25}$/)
        .nullable(),
      meta_pixel_id: z
        .string()
        .regex(/^[0-9]{5,25}$/)
        .nullable(),
    }),
    budgets: z.strictObject({
      global_daily_cap_ars: z.int().nonnegative(),
      global_monthly_cap_ars: z.int().nonnegative(),
      owner_approval_threshold_pct_of_monthly: z.number().min(0).max(100),
    }),
    test: z.strictObject({
      template: z.string().min(1),
      daily_budget_usd_equiv: nonNeg,
      initial_cap_multiple: multiple,
      kill_multiple: multiple,
      extended_cap_multiple: multiple,
      validated_min_purchases: z.int().positive(),
      breakeven_basis_min_orders_for_aov: z.int().positive(),
    }),
    ads: z.strictObject({
      daily_cap_usd: z.number().positive(),
      monthly_cap_usd: z.number().positive(),
      campaign_daily_budget_usd: z.number().positive(),
      ars_per_usd: z.number().positive(),
      ad_tax_rate: nonNeg,
      fee_rates: z.array(z.number().min(0).max(0.5)).max(10),
      country: z.string().regex(/^[A-Z]{2}$/),
      min_age: z.int().min(18).max(65),
    }),
    governor: z.strictObject({
      max_budget_increase_pct_24h: z.number().min(0).max(100),
      max_new_campaigns_per_day: z.int().nonnegative(),
      kill_ad_spend_multiple_of_breakeven_cpa: multiple,
      kill_adset_spend_multiple_of_breakeven_cpa: multiple,
      spend_velocity_alert_multiple: multiple,
      spend_velocity_pause_multiple: multiple,
      refund_chargeback_rate_pause: z.number().min(0).max(1),
    }),
    pricing: z.strictObject({
      main_price_ars: z.int().positive(),
      bump_price_ars: z.int().positive(),
      pack_two_products_price_ars: z.int().positive(),
      allowed_main_range_ars: z.tuple([z.int().positive(), z.int().positive()]),
      min_margin_over_variable_cost_pct: z.number().min(0).max(100),
    }),
    delivery: z.strictObject({
      link_expiry_days: z.int().positive(),
      max_downloads: z.int().positive(),
      signed_url_ttl_seconds: z.int().positive(),
      stamp_pdf_with_buyer: z.boolean(),
    }),
    media: z.strictObject({ max_usd_per_product: nonNeg }),
    agents: z.strictObject({ timezone: z.string().min(1) }),
    scoring: z.strictObject({ approval_threshold: z.number().min(0).max(100) }),
  })
  .refine((d) => d.pricing.allowed_main_range_ars[0] <= d.pricing.allowed_main_range_ars[1], {
    message: 'pricing.allowed_main_range_ars must be [min, max]',
  })
  .refine(
    (d) =>
      d.pricing.main_price_ars >= d.pricing.allowed_main_range_ars[0] &&
      d.pricing.main_price_ars <= d.pricing.allowed_main_range_ars[1],
    { message: 'pricing.main_price_ars outside allowed_main_range_ars' },
  )
  .refine(
    (d) => d.governor.spend_velocity_pause_multiple > d.governor.spend_velocity_alert_multiple,
    {
      message: 'spend_velocity_pause_multiple must exceed spend_velocity_alert_multiple',
    },
  )
  .refine((d) => d.test.kill_multiple <= d.test.initial_cap_multiple, {
    message: 'test.kill_multiple must not exceed test.initial_cap_multiple',
  });

export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
const ModelAlias = z.enum(['strategic', 'writer', 'checker']);

const usdPerMtok = z.strictObject({
  in: nonNeg,
  out: nonNeg,
  cache_read: nonNeg.nullable(),
  long_context_over_tokens: z.int().positive().optional(),
  long_in: nonNeg.optional(),
  long_out: nonNeg.optional(),
});

export const ModelsSchema = z
  .strictObject({
    llm: z.record(
      ModelAlias,
      z.strictObject({ model: z.string().regex(/^claude-/), effort: z.enum(EFFORTS).nullable() }),
    ),
    pricing_usd_per_mtok: z.record(z.string(), usdPerMtok),
    web_search_usd_per_1000: nonNeg,
    managed_agents_session_hour_usd: nonNeg,
    deprecations: z.record(
      z.string(),
      z.strictObject({ deprecated_at: z.iso.date(), retire_at: z.iso.date().optional() }),
    ),
  })
  .refine((m) => Object.values(m.llm).every((e) => e.model in m.pricing_usd_per_mtok), {
    message: 'every llm alias must have a pricing entry',
  });

const mediaEntry = z.strictObject({
  provider: z.enum(['openai', 'google', 'fal', 'higgsfield', 'elevenlabs']),
  model: z.string().nullable(),
  fallback: z.string().optional(),
  usd_per_mtok: z.strictObject({ in: nonNeg, out: nonNeg, cached: nonNeg }).optional(),
  usd_per_sec: nonNeg.optional(),
  usd_per_1k_chars: nonNeg.nullable().optional(),
  res: z.string().optional(),
  voice: z.string().nullable().optional(),
  verified: z.boolean(),
});

export const MediaModelsSchema = z
  .strictObject({
    image: z.record(z.string(), mediaEntry),
    video: z.record(z.string(), mediaEntry),
    tts: z.record(z.string(), mediaEntry),
  })
  .refine(
    (m) =>
      [m.image, m.video, m.tts].every((group) =>
        Object.values(group).every((e) => !e.verified || e.model !== null),
      ),
    { message: 'a verified media alias must name a model' },
  );

/** Ops API tool name: `dominio_accion` in snake_case (§7.2). */
export const OpsToolName = z.string().regex(/^[a-z]+(_[a-z]+)+$/, 'tool names are dominio_accion');

const cron = z.string().regex(/^(\S+\s+){4}\S+$/, 'cron needs 5 fields');
const trigger = z.union([
  z.strictObject({ cron, market: z.enum(['US', 'AR']).optional() }),
  z.strictObject({ event: z.string().min(1) }),
]);

export const AgentsSchema = z
  .strictObject({
    timezone: z.string(),
    agents: z.record(
      z.string().regex(/^[a-z][a-z-]*$/),
      z.strictObject({
        model: ModelAlias,
        deep_dive_model: ModelAlias.optional(),
        escalation_model: ModelAlias.optional(),
        triggers: z.array(trigger).min(1),
        web: z.union([z.boolean(), z.literal('limited')]),
        budget_usd_per_session: z.number().positive(),
        ops_tools: z.array(OpsToolName).min(1),
        submit_tool: OpsToolName.refine((n) => n.endsWith('_submit_result'), {
          message: 'submit_tool must be a *_submit_result tool (§8.1)',
        }),
      }),
    ),
  })
  .refine(
    (a) =>
      Object.values(a.agents).every((ag) =>
        ag.triggers.every((t) => !('cron' in t) || t.cron.split(/\s+/)[0] !== '0'),
      ),
    { message: 'avoid minute :00 in agent crons (§9.2)' },
  )
  .refine(
    (a) =>
      Object.values(a.agents).every(
        (ag) =>
          new Set(ag.ops_tools).size === ag.ops_tools.length &&
          !ag.ops_tools.some((t) => t.endsWith('_submit_result')),
      ),
    { message: 'ops_tools must be unique and must not list submit tools (use submit_tool)' },
  )
  .refine(
    (a) => {
      const submits = Object.values(a.agents).map((ag) => ag.submit_tool);
      return new Set(submits).size === submits.length;
    },
    { message: 'each agent needs its own submit_tool' },
  );

export const ScoringSchema = z
  .strictObject({
    approval_threshold: z.number().min(0).max(100),
    blocking_risk_flags: z.array(z.string()),
    dimensions: z.record(
      z.string(),
      z.strictObject({
        weight: z.number().positive(),
        inverse: z.boolean().optional(),
        min_evidence: z.string().optional(),
        min_findings: z.int().min(0).optional(),
        evidence_market: z.enum(['US', 'AR']).optional(),
      }),
    ),
    owner_validation_signal: z.strictObject({
      us_min_distinct_advertisers: z.int().nonnegative(),
      us_min_ad_age_days: z.int().nonnegative(),
      ar_max_advertisers: z.int().nonnegative(),
    }),
  })
  .refine((s) => Object.values(s.dimensions).reduce((acc, d) => acc + d.weight, 0) === 100, {
    message: 'scoring weights must sum to 100',
  });

export const ProductSchema = z.strictObject({
  qa: z.strictObject({
    min_useful_pages: z.int().positive(),
    useful_page_min_chars: z.int().positive(),
    max_similarity_ratio: z.number().min(0).max(1),
    max_repetition_ratio: z.number().min(0).max(1),
    rubric_min_average: z.number().min(1).max(5),
    rubric_min_criterion: z.number().min(1).max(5),
  }),
  writing: z.strictObject({
    max_words_per_session: z.int().positive(),
    max_fact_check_rounds: z.int().min(0),
  }),
  disclaimers: z.strictObject({
    always: z.string().min(20),
    by_flag: z.record(z.string().regex(/^[a-z][a-z0-9_]*$/), z.string().min(20)),
  }),
});
export type ProductConfig = z.infer<typeof ProductSchema>;

export type Defaults = z.infer<typeof DefaultsSchema>;
export type Models = z.infer<typeof ModelsSchema>;
export type MediaModels = z.infer<typeof MediaModelsSchema>;
export type AgentsConfig = z.infer<typeof AgentsSchema>;
export type Scoring = z.infer<typeof ScoringSchema>;

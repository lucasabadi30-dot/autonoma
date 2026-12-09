/**
 * §13.1 brand rule, decided in code from the brand-designer's assessment: create a new brand
 * only if (a) the niche fits no active brand and (b) ≥ 3 products are projected in the niche or
 * the audience is clearly different — and only below `max_active_brands`. Otherwise reuse.
 */
export interface BrandFit {
  brand_id: string;
  /** The niche fits the brand's promise and voice. */
  fits: boolean;
  /** 0–10, how well it fits (picks the brand to reuse). */
  score: number;
  reason: string;
}

export interface BrandRuleInput {
  /** One assessment per active brand (none when there is no brand yet). */
  fits: BrandFit[];
  projected_products: number;
  audience_distinct: boolean;
  active_brands: number;
  max_active_brands: number;
}

export type BrandDecision =
  { action: 'reuse'; brand_id: string; reason: string } | { action: 'create'; reason: string };

export function decideBrand(i: BrandRuleInput): BrandDecision {
  const ranked = [...i.fits].sort((a, b) => b.score - a.score);
  const best = ranked[0];
  const fitting = ranked.find((f) => f.fits);
  if (fitting)
    return {
      action: 'reuse',
      brand_id: fitting.brand_id,
      reason: `13.1: el nicho encaja con una marca activa (${fitting.reason})`,
    };
  if (!best) return { action: 'create', reason: '13.1: no hay marcas activas' };
  const warranted = i.projected_products >= 3 || i.audience_distinct;
  if (!warranted)
    return {
      action: 'reuse',
      brand_id: best.brand_id,
      reason: `13.1: no encaja con ninguna marca, pero se proyectan ${i.projected_products} productos (< 3) y la audiencia no es claramente distinta: se reutiliza la más cercana`,
    };
  if (i.active_brands >= i.max_active_brands)
    return {
      action: 'reuse',
      brand_id: best.brand_id,
      reason: `13.1: correspondería una marca nueva, pero ya hay ${i.active_brands} activas (máximo ${i.max_active_brands}): se reutiliza la más cercana`,
    };
  return {
    action: 'create',
    reason: `13.1: no encaja con ninguna marca activa y ${
      i.projected_products >= 3
        ? `se proyectan ${i.projected_products} productos`
        : 'la audiencia es claramente distinta'
    }`,
  };
}

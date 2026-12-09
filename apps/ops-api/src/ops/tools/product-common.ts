import { z } from 'zod';
import { type ToolContext, ToolInputError } from '../types.js';

export const ProductId = z.uuid();

export interface ProductRow {
  id: string;
  opportunity_id: string | null;
  status: string;
  style: string | null;
  risk_flags: string[];
  source_ids: string[];
  outline: unknown;
}

/** Statuses in which the product's content may still change. */
export const EDITABLE = ['planning', 'writing', 'fact_checking', 'designing', 'qa'] as const;

export async function loadProduct(ctx: ToolContext, productId: string): Promise<ProductRow> {
  const [p] = await ctx.sql<ProductRow[]>`
    select id, opportunity_id, status, style, risk_flags, source_ids, outline
    from products where id = ${productId}`;
  if (!p) throw new ToolInputError(`unknown product_id ${productId}`);
  return p;
}

export function assertEditable(p: ProductRow): void {
  if (!(EDITABLE as readonly string[]).includes(p.status))
    throw new ToolInputError(`product ${p.id} is ${p.status}: its content can no longer change`);
}

/** Excerpts of the product's verified sources (reference texts for the 5-gram check). */
export async function sourceExcerpts(
  ctx: ToolContext,
  sourceIds: readonly string[],
): Promise<string[]> {
  if (!sourceIds.length) return [];
  const rows = await ctx.sql<{ excerpt: string | null }[]>`
    select excerpt from sources where id = any(${sourceIds as string[]}) and excerpt is not null`;
  return rows.map((r) => r.excerpt!);
}

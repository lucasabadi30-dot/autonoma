/**
 * Shopify Admin GraphQL client for the single Dumo store (ADR-0012).
 * Auth: Dev Dashboard app + client credentials grant (tokens last 24 h), per shopify.dev
 * "Authenticate an app for stores in your organization" (checked 2026-12-10).
 */
export const API_VERSION = '2026-10';
/** The store's myshopify domain (not a secret). */
export const DEFAULT_SHOP = '1jeymn-0w.myshopify.com';
export const METAFIELD_NS = 'autonoma';

type Fetch = typeof fetch;

export interface ShopifyConfig {
  shop: string;
  clientId: string;
  clientSecret: string;
  fetch?: Fetch;
  now?: () => number;
}

export class ShopifyError extends Error {
  override name = 'ShopifyError';
}

export function shopifyFromEnv(env: NodeJS.ProcessEnv = process.env): ShopifyClient | null {
  const clientId = env.SHOPIFY_CLIENT_ID;
  const clientSecret = env.SHOPIFY_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;
  return new ShopifyClient({ shop: env.SHOPIFY_SHOP || DEFAULT_SHOP, clientId, clientSecret });
}

export interface ListingInput {
  /** Our products.id, stored as a metafield and used as the upsert key. */
  productId: string;
  handle: string;
  title: string;
  descriptionHtml: string;
  seoTitle: string;
  seoDescription: string;
  vendor: string;
  /** Variants in display order; the first is the default (the bonus is never preselected). */
  variants: { name: string; priceCents: bigint; offerIds: string[] }[];
  imageUrls: string[];
}

export interface Listing {
  shopifyProductId: string;
  handle: string;
  onlineStoreUrl: string | null;
  variantIds: string[];
}

export interface OrderCheck {
  name: string;
  paid: boolean;
  cancelled: boolean;
  /** Our product ids (metafield) and which variant title was bought. */
  lines: { productId: string | null; variantTitle: string | null }[];
}

const money = (cents: bigint) => `${cents / 100n}.${(cents % 100n).toString().padStart(2, '0')}`;

export class ShopifyClient {
  private token: { value: string; expires: number } | null = null;
  private readonly f: Fetch;
  private readonly now: () => number;

  constructor(private readonly cfg: ShopifyConfig) {
    if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(cfg.shop))
      throw new ShopifyError(`invalid shop domain: ${cfg.shop}`);
    this.f = cfg.fetch ?? fetch;
    this.now = cfg.now ?? Date.now;
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expires > this.now() + 60_000) return this.token.value;
    const res = await this.f(`https://${this.cfg.shop}/admin/oauth/access_token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: this.cfg.clientId,
        client_secret: this.cfg.clientSecret,
      }),
    });
    if (!res.ok) throw new ShopifyError(`token request failed: HTTP ${res.status}`);
    const j = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!j.access_token) throw new ShopifyError('token response without access_token');
    this.token = { value: j.access_token, expires: this.now() + (j.expires_in ?? 86_400) * 1000 };
    return j.access_token;
  }

  async graphql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
    const res = await this.f(`https://${this.cfg.shop}/admin/api/${API_VERSION}/graphql.json`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-shopify-access-token': await this.accessToken(),
      },
      body: JSON.stringify({ query, variables }),
    });
    if (!res.ok) throw new ShopifyError(`Admin API HTTP ${res.status}`);
    const j = (await res.json()) as { data?: T; errors?: { message: string }[] };
    if (j.errors?.length) throw new ShopifyError(j.errors.map((e) => e.message).join('; '));
    if (!j.data) throw new ShopifyError('Admin API response without data');
    return j.data;
  }

  /** Creates or updates the product (keyed by our product id) and publishes it to the Online Store. */
  async upsertListing(l: ListingInput): Promise<Listing> {
    const option = 'Versión';
    const input = {
      title: l.title,
      handle: l.handle,
      descriptionHtml: l.descriptionHtml,
      vendor: l.vendor,
      productType: 'Producto digital',
      status: 'ACTIVE',
      seo: { title: l.seoTitle, description: l.seoDescription },
      productOptions: [{ name: option, values: l.variants.map((v) => ({ name: v.name })) }],
      variants: l.variants.map((v) => ({
        optionValues: [{ optionName: option, name: v.name }],
        price: money(v.priceCents),
        taxable: false,
        inventoryPolicy: 'CONTINUE',
        inventoryItem: { requiresShipping: false, tracked: false },
        metafields: [
          {
            namespace: METAFIELD_NS,
            key: 'offer_ids',
            type: 'single_line_text_field',
            value: v.offerIds.join(','),
          },
        ],
      })),
      metafields: [
        {
          namespace: METAFIELD_NS,
          key: 'product_id',
          type: 'single_line_text_field',
          value: l.productId,
        },
      ],
      ...(l.imageUrls.length
        ? {
            files: l.imageUrls.map((u, i) => ({
              originalSource: u,
              contentType: 'IMAGE',
              alt: `${l.title} — imagen ${i + 1}`,
            })),
          }
        : {}),
    };
    const d = await this.graphql<{
      productSet: {
        product: {
          id: string;
          handle: string;
          onlineStoreUrl: string | null;
          variants: { nodes: { id: string }[] };
        } | null;
        userErrors: { field: string[] | null; message: string }[];
      };
    }>(
      `mutation Set($identifier: ProductSetIdentifiers, $input: ProductSetInput!) {
        productSet(identifier: $identifier, input: $input, synchronous: true) {
          product { id handle onlineStoreUrl variants(first: 10) { nodes { id } } }
          userErrors { field message }
        }
      }`,
      { identifier: { handle: l.handle }, input },
    );
    const errs = d.productSet.userErrors;
    if (errs.length || !d.productSet.product)
      throw new ShopifyError(
        `productSet: ${errs.map((e) => e.message).join('; ') || 'no product'}`,
      );
    const p = d.productSet.product;
    await this.publishToOnlineStore(p.id);
    const after = await this.graphql<{ product: { onlineStoreUrl: string | null } | null }>(
      `query P($id: ID!) { product(id: $id) { onlineStoreUrl } }`,
      { id: p.id },
    );
    return {
      shopifyProductId: p.id,
      handle: p.handle,
      onlineStoreUrl: after.product?.onlineStoreUrl ?? p.onlineStoreUrl,
      variantIds: p.variants.nodes.map((v) => v.id),
    };
  }

  /** Online Store, plus the Facebook & Instagram catalog when that channel is installed. */
  private async publishToOnlineStore(id: string): Promise<void> {
    const pubs = await this.graphql<{
      publications: { nodes: { id: string; catalog: { title: string } | null }[] };
    }>(`{ publications(first: 20) { nodes { id catalog { title } } } }`);
    const targets = pubs.publications.nodes.filter((p) =>
      /tienda online|online store|facebook/i.test(p.catalog?.title ?? ''),
    );
    if (!targets.some((p) => /tienda online|online store/i.test(p.catalog?.title ?? '')))
      throw new ShopifyError('Online Store publication not found');
    const d = await this.graphql<{
      publishablePublish: { userErrors: { message: string }[] };
    }>(
      `mutation Pub($id: ID!, $input: [PublicationInput!]!) {
        publishablePublish(id: $id, input: $input) { userErrors { message } }
      }`,
      { id, input: targets.map((p) => ({ publicationId: p.id })) },
    );
    const errs = d.publishablePublish.userErrors;
    if (errs.length) throw new ShopifyError(`publish: ${errs.map((e) => e.message).join('; ')}`);
  }

  /** Reads an order (no customer fields: protected data level 1 only). */
  async order(orderId: string): Promise<OrderCheck | null> {
    if (!/^\d{1,20}$/.test(orderId)) return null;
    const d = await this.graphql<{
      order: {
        name: string;
        displayFinancialStatus: string | null;
        cancelledAt: string | null;
        lineItems: {
          nodes: {
            variantTitle: string | null;
            product: { metafield: { value: string } | null } | null;
          }[];
        };
      } | null;
    }>(
      `query O($id: ID!) {
        order(id: $id) {
          name displayFinancialStatus cancelledAt
          lineItems(first: 50) { nodes { variantTitle product { metafield(namespace: "${METAFIELD_NS}", key: "product_id") { value } } } }
        }
      }`,
      { id: `gid://shopify/Order/${orderId}` },
    );
    if (!d.order) return null;
    return {
      name: d.order.name,
      paid: d.order.displayFinancialStatus === 'PAID',
      cancelled: d.order.cancelledAt !== null,
      lines: d.order.lineItems.nodes.map((n) => ({
        productId: n.product?.metafield?.value ?? null,
        variantTitle: n.variantTitle,
      })),
    };
  }
}

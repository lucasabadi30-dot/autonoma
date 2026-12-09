import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, normalize } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/** Private bucket for product files (PDF/XLSX). Downloads only via short signed URLs. */
export const PRODUCTS_BUCKET = 'products';
/** Private bucket for brand kits (ZIP, logos). */
export const BRANDS_BUCKET = 'brands';

const ALLOWED_TYPES: Record<string, string[]> = {
  [BRANDS_BUCKET]: ['application/zip', 'image/png', 'image/svg+xml', 'text/html'],
};
const DEFAULT_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'image/png',
  'image/jpeg',
  'text/html',
];

export interface StoredObject {
  bucket: string;
  path: string;
  bytes: number;
  sha256: string;
}

export interface AssetStore {
  readonly kind: 'supabase' | 'fs';
  put(bucket: string, path: string, data: Uint8Array, contentType: string): Promise<StoredObject>;
  get(bucket: string, path: string): Promise<Uint8Array>;
  /** Short-lived download URL (§10.2: 600 s). */
  signedUrl(bucket: string, path: string, ttlSeconds: number): Promise<string>;
}

const SAFE_PATH = /^[a-z0-9][a-z0-9/_.-]{0,400}$/;

export function checkPath(path: string): string {
  if (!SAFE_PATH.test(path) || path.includes('..') || path.includes('//'))
    throw new Error(`unsafe storage path: ${path}`);
  return path;
}

export const sha256 = (data: Uint8Array): string => createHash('sha256').update(data).digest('hex');

/**
 * Supabase Storage via supabase-js (docs/integrations/supabase.md). The secret key
 * (sb_secret_…) bypasses RLS: server-side only, never logged.
 */
export class SupabaseAssetStore implements AssetStore {
  readonly kind = 'supabase' as const;
  private readonly client: SupabaseClient;
  private readonly ensured = new Set<string>();

  constructor(url: string, secretKey: string) {
    this.client = createClient(url, secretKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  private async ensureBucket(bucket: string): Promise<void> {
    if (this.ensured.has(bucket)) return;
    const { data } = await this.client.storage.getBucket(bucket);
    if (!data) {
      const { error } = await this.client.storage.createBucket(bucket, {
        public: false,
        fileSizeLimit: '50MB',
        allowedMimeTypes: ALLOWED_TYPES[bucket] ?? DEFAULT_TYPES,
      });
      if (error && !/already exists/i.test(error.message))
        throw new Error(`createBucket ${bucket}: ${error.message}`);
    } else if (data.public) {
      throw new Error(`bucket ${bucket} is public; product files must be private`);
    }
    this.ensured.add(bucket);
  }

  async put(
    bucket: string,
    path: string,
    data: Uint8Array,
    contentType: string,
  ): Promise<StoredObject> {
    checkPath(path);
    await this.ensureBucket(bucket);
    const { error } = await this.client.storage
      .from(bucket)
      .upload(path, data, { contentType, upsert: true, cacheControl: '3600' });
    if (error) throw new Error(`upload ${bucket}/${path}: ${error.message}`);
    return { bucket, path, bytes: data.byteLength, sha256: sha256(data) };
  }

  async get(bucket: string, path: string): Promise<Uint8Array> {
    const { data, error } = await this.client.storage.from(bucket).download(checkPath(path));
    if (error || !data) throw new Error(`download ${bucket}/${path}: ${error?.message ?? 'empty'}`);
    return new Uint8Array(await data.arrayBuffer());
  }

  async signedUrl(bucket: string, path: string, ttlSeconds: number): Promise<string> {
    const { data, error } = await this.client.storage
      .from(bucket)
      .createSignedUrl(checkPath(path), ttlSeconds);
    if (error || !data)
      throw new Error(`signedUrl ${bucket}/${path}: ${error?.message ?? 'empty'}`);
    return data.signedUrl;
  }
}

/** Local filesystem store for development and tests. */
export class FsAssetStore implements AssetStore {
  readonly kind = 'fs' as const;
  constructor(private readonly root: string) {}

  private file(bucket: string, path: string): string {
    return normalize(join(this.root, checkPath(bucket), checkPath(path)));
  }

  async put(bucket: string, path: string, data: Uint8Array): Promise<StoredObject> {
    const f = this.file(bucket, path);
    await mkdir(dirname(f), { recursive: true });
    await writeFile(f, data);
    return { bucket, path, bytes: data.byteLength, sha256: sha256(data) };
  }

  async get(bucket: string, path: string): Promise<Uint8Array> {
    return new Uint8Array(await readFile(this.file(bucket, path)));
  }

  async signedUrl(bucket: string, path: string): Promise<string> {
    return `file://${this.file(bucket, path)}`;
  }
}

/** Supabase project URL from a Supabase pooler/direct DATABASE_URL (user postgres.<ref> or host db.<ref>.supabase.co). */
export function supabaseUrlFromDatabaseUrl(databaseUrl: string): string | null {
  try {
    const u = new URL(databaseUrl);
    const fromUser = /^postgres\.([a-z0-9]{20})$/.exec(decodeURIComponent(u.username));
    if (fromUser) return `https://${fromUser[1]}.supabase.co`;
    const fromHost = /^db\.([a-z0-9]{20})\.supabase\.co$/.exec(u.hostname);
    if (fromHost) return `https://${fromHost[1]}.supabase.co`;
  } catch {
    // not a URL
  }
  return null;
}

/** Store from env: Supabase when SUPABASE_SECRET_KEY is set, else the local fallback dir (dev/test only). */
export function assetStoreFromEnv(env: NodeJS.ProcessEnv = process.env): AssetStore | null {
  const key = env.SUPABASE_SECRET_KEY;
  const url =
    env.SUPABASE_URL ?? (env.DATABASE_URL ? supabaseUrlFromDatabaseUrl(env.DATABASE_URL) : null);
  if (key && url) return new SupabaseAssetStore(url, key);
  if (env.ASSET_STORE_DIR) return new FsAssetStore(env.ASSET_STORE_DIR);
  return null;
}

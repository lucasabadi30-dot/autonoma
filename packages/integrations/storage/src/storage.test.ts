import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  assetStoreFromEnv,
  checkPath,
  FsAssetStore,
  sha256,
  supabaseUrlFromDatabaseUrl,
} from './index.js';

describe('storage', () => {
  it('derives the project URL from Supabase database URLs', () => {
    expect(
      supabaseUrlFromDatabaseUrl(
        'postgres://postgres.abcdefghijklmnopqrst:pw@aws-0-us-west-2.pooler.supabase.com:6543/postgres',
      ),
    ).toBe('https://abcdefghijklmnopqrst.supabase.co');
    expect(
      supabaseUrlFromDatabaseUrl(
        'postgres://postgres:pw@db.abcdefghijklmnopqrst.supabase.co:5432/postgres',
      ),
    ).toBe('https://abcdefghijklmnopqrst.supabase.co');
    expect(supabaseUrlFromDatabaseUrl('postgres://postgres:pw@localhost:5432/postgres')).toBeNull();
  });

  it('rejects path traversal and odd paths', () => {
    expect(() => checkPath('../etc/passwd')).toThrow();
    expect(() => checkPath('a//b')).toThrow();
    expect(() => checkPath('/abs')).toThrow();
    expect(checkPath('p/0190a3c4/ebook-v1.pdf')).toBe('p/0190a3c4/ebook-v1.pdf');
  });

  it('fs store round-trips bytes with sha256', async () => {
    const store = new FsAssetStore(await mkdtemp(join(tmpdir(), 'assets-')));
    const data = new TextEncoder().encode('hola');
    const o = await store.put('products', 'x/a.pdf', data);
    expect(o).toMatchObject({ bytes: 4, sha256: sha256(data) });
    expect(new TextDecoder().decode(await store.get('products', 'x/a.pdf'))).toBe('hola');
  });

  it('picks Supabase only with a secret key', () => {
    expect(
      assetStoreFromEnv({ DATABASE_URL: 'postgres://postgres.abcdefghijklmnopqrst:pw@h:6543/p' }),
    ).toBeNull();
    expect(
      assetStoreFromEnv({
        DATABASE_URL: 'postgres://postgres.abcdefghijklmnopqrst:pw@h:6543/p',
        SUPABASE_SECRET_KEY: 'sb_secret_x',
      })?.kind,
    ).toBe('supabase');
    expect(assetStoreFromEnv({ ASSET_STORE_DIR: '/tmp/x' })?.kind).toBe('fs');
  });
});

import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Sql } from 'postgres';
import { sha256Hex } from '@autonoma/shared';

/**
 * Versioned SQL migrations with hand-written down files.
 * Layout: migrations/NNNN_name.up.sql + migrations/NNNN_name.down.sql.
 * Each migration runs in its own transaction; a session advisory lock keeps
 * two runners from migrating concurrently. Applied files are checksummed so
 * editing an applied migration is detected instead of silently ignored.
 */
export const DEFAULT_MIGRATIONS_DIR = fileURLToPath(new URL('../migrations', import.meta.url));
const LOCK_KEY = 727_001_001;

export interface Migration {
  version: string;
  name: string;
  up: string;
  down: string;
  checksum: string;
}

export async function loadMigrations(dir = DEFAULT_MIGRATIONS_DIR): Promise<Migration[]> {
  const files = await readdir(dir);
  const ups = files.filter((f) => f.endsWith('.up.sql')).sort();
  const out: Migration[] = [];
  for (const upFile of ups) {
    const base = upFile.slice(0, -'.up.sql'.length);
    const match = /^(\d{4})_([a-z0-9_]+)$/.exec(base);
    if (!match) throw new Error(`Bad migration file name: ${upFile}`);
    const downFile = `${base}.down.sql`;
    if (!files.includes(downFile)) throw new Error(`Missing down migration for ${upFile}`);
    const up = await readFile(join(dir, upFile), 'utf8');
    const down = await readFile(join(dir, downFile), 'utf8');
    out.push({ version: match[1]!, name: match[2]!, up, down, checksum: sha256Hex(up) });
  }
  const versions = out.map((m) => m.version);
  if (new Set(versions).size !== versions.length) throw new Error('Duplicate migration version');
  return out;
}

async function ensureTable(sql: Sql): Promise<void> {
  await sql`
    create table if not exists schema_migrations (
      version text primary key,
      name text not null,
      checksum text not null,
      applied_at timestamptz not null default now()
    )`;
}

async function withLock<T>(sql: Sql, fn: () => Promise<T>): Promise<T> {
  const conn = await sql.reserve();
  try {
    await conn`select pg_advisory_lock(${LOCK_KEY})`;
    try {
      return await fn();
    } finally {
      await conn`select pg_advisory_unlock(${LOCK_KEY})`;
    }
  } finally {
    conn.release();
  }
}

export async function appliedMigrations(
  sql: Sql,
): Promise<{ version: string; checksum: string }[]> {
  await ensureTable(sql);
  return sql<{ version: string; checksum: string }[]>`
    select version, checksum from schema_migrations order by version`;
}

export async function migrateUp(sql: Sql, dir = DEFAULT_MIGRATIONS_DIR): Promise<string[]> {
  const migrations = await loadMigrations(dir);
  return withLock(sql, async () => {
    const applied = new Map((await appliedMigrations(sql)).map((r) => [r.version, r.checksum]));
    for (const m of migrations) {
      const sum = applied.get(m.version);
      if (sum !== undefined && sum !== m.checksum) {
        throw new Error(`Migration ${m.version}_${m.name} was edited after being applied`);
      }
    }
    const done: string[] = [];
    for (const m of migrations) {
      if (applied.has(m.version)) continue;
      await sql.begin(async (tx) => {
        await tx.unsafe(m.up).simple();
        await tx`insert into schema_migrations (version, name, checksum)
                 values (${m.version}, ${m.name}, ${m.checksum})`;
      });
      done.push(`${m.version}_${m.name}`);
    }
    return done;
  });
}

export async function migrateDown(
  sql: Sql,
  steps = 1,
  dir = DEFAULT_MIGRATIONS_DIR,
): Promise<string[]> {
  const migrations = await loadMigrations(dir);
  const byVersion = new Map(migrations.map((m) => [m.version, m]));
  return withLock(sql, async () => {
    const applied = (await appliedMigrations(sql)).map((r) => r.version).reverse();
    const done: string[] = [];
    for (const version of applied.slice(0, steps)) {
      const m = byVersion.get(version);
      if (!m) throw new Error(`No migration file for applied version ${version}`);
      await sql.begin(async (tx) => {
        await tx.unsafe(m.down).simple();
        await tx`delete from schema_migrations where version = ${m.version}`;
      });
      done.push(`${m.version}_${m.name}`);
    }
    return done;
  });
}

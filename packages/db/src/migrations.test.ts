import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core';
import { is } from 'drizzle-orm';
import { PgTable as PgTableClass } from 'drizzle-orm/pg-core';
import postgres, { type Sql } from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newId } from '@autonoma/shared';
import { loadMigrations, migrateDown, migrateUp } from './migrator.js';
import * as schema from './schema/index.js';
import { seed } from './seed.js';

/**
 * Runs against a real Postgres with pgvector (local apt install or the CI
 * service container). TEST_DATABASE_URL must point at a server where the user
 * can CREATE DATABASE; each run uses a fresh, throwaway database.
 */
const ADMIN_URL = process.env.TEST_DATABASE_URL;
if (process.env.CI && !ADMIN_URL) throw new Error('TEST_DATABASE_URL is required in CI');
const run = ADMIN_URL ? describe : describe.skip;

run('migrations (real Postgres)', () => {
  const dbName = `autonoma_test_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  let admin: Sql;
  let sql: Sql;

  beforeAll(async () => {
    admin = postgres(ADMIN_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`create database ${dbName}`);
    const url = new URL(ADMIN_URL!);
    url.pathname = `/${dbName}`;
    sql = postgres(url.toString(), {
      max: 2,
      onnotice: () => {},
      types: { bigint: postgres.BigInt },
    });
  });

  afterAll(async () => {
    await sql?.end();
    await admin?.unsafe(`drop database if exists ${dbName} with (force)`);
    await admin?.end();
  });

  const tables = Object.values(schema).filter((v): v is PgTable => is(v, PgTableClass));

  async function publicTables(): Promise<string[]> {
    const rows = await sql<{ tablename: string }[]>`
      select tablename from pg_tables where schemaname = 'public' and tablename <> 'schema_migrations'
      order by tablename`;
    return rows.map((r) => r.tablename);
  }

  it('applies every migration on a clean database', async () => {
    const all = await loadMigrations();
    const applied = await migrateUp(sql);
    expect(applied).toHaveLength(all.length);
    expect(await migrateUp(sql)).toEqual([]); // idempotent
  });

  it('creates exactly the tables and columns declared in the Drizzle schema', async () => {
    expect(await publicTables()).toEqual(tables.map((t) => getTableConfig(t).name).sort());
    for (const t of tables) {
      const cfg = getTableConfig(t);
      const cols = await sql<{ column_name: string }[]>`
        select column_name from information_schema.columns
        where table_schema = 'public' and table_name = ${cfg.name} order by column_name`;
      expect(
        cols.map((c) => c.column_name),
        cfg.name,
      ).toEqual(cfg.columns.map((c) => c.name).sort());
    }
  });

  it('enables RLS on every table and keeps updated_at current', async () => {
    const noRls = await sql`
      select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
        and relname <> 'schema_migrations'`;
    expect(noRls).toHaveLength(0);

    const id = newId();
    await sql`insert into alerts (id, severity, code, message, updated_at)
              values (${id}, 'info', 'test', 'x', now() - interval '1 day')`;
    await sql`update alerts set message = 'y' where id = ${id}`;
    const [row] = await sql<{ fresh: boolean }[]>`
      select updated_at > now() - interval '1 minute' as fresh from alerts where id = ${id}`;
    expect(row?.fresh).toBe(true);
    await sql`delete from alerts where id = ${id}`;
  });

  it('exposes the four materialized views (empty in Etapa 1)', async () => {
    const views = await sql<{ matviewname: string }[]>`
      select matviewname from pg_matviews where schemaname = 'public' order by 1`;
    expect(views.map((v) => v.matviewname)).toEqual([
      'v_campaign_health',
      'v_cash_overview',
      'v_funnel',
      'v_product_pnl',
    ]);
    await sql`refresh materialized view concurrently v_product_pnl`;
  });

  it('enforces key constraints from §6', async () => {
    await expect(sql`insert into kill_switch (id) values (2)`).rejects.toThrow(
      /kill_switch_single_row_chk/,
    );
    await expect(
      sql`insert into budget_policies (id, scope, period, cap_cents, created_by)
          values (${newId()}, 'galaxy', 'day', 0, 't')`,
    ).rejects.toThrow(/budget_policies_scope_chk/);
    const key = `k-${newId()}`;
    await sql`insert into audit_log (id, actor, action, status, idempotency_key, correlation_id)
              values (${newId()}, 'test', 'meta_set_budget', 'ok', ${key}, 'c')`;
    await expect(
      sql`insert into audit_log (id, actor, action, status, idempotency_key, correlation_id)
          values (${newId()}, 'test', 'meta_set_budget', 'ok', ${key}, 'c')`,
    ).rejects.toThrow(/audit_log_action_idem_uq/);
    await sql`delete from audit_log where idempotency_key = ${key}`;
    // citext: emails are case-insensitive unique
    await sql`insert into customers (id, email) values (${newId()}, 'Ana@Example.com')`;
    await expect(
      sql`insert into customers (id, email) values (${newId()}, 'ana@example.com')`,
    ).rejects.toThrow();
    await sql`delete from customers`;
  });

  it('seeds settings, tax placeholders and zero budgets idempotently', async () => {
    await seed(sql);
    await seed(sql);
    const settings = await sql`select key from settings`;
    expect(settings.length).toBeGreaterThanOrEqual(9);
    const taxes = await sql<{ notes: string }[]>`select notes from tax_rules`;
    expect(taxes).toHaveLength(4);
    expect(taxes.every((t) => t.notes.startsWith('needs_accountant_review'))).toBe(true);
    const budgets = await sql<{ cap_cents: bigint }[]>`select cap_cents from budget_policies`;
    expect(budgets).toHaveLength(2);
    expect(budgets.every((b) => b.cap_cents === 0n)).toBe(true);
    const [ks] = await sql<{ engaged: boolean }[]>`select engaged from kill_switch`;
    expect(ks?.engaged).toBe(false);
    const brands = await sql<{ slug: string }[]>`select slug from brands`;
    expect(brands.map((b) => b.slug)).toEqual(['dumo']);
    const tasks = await sql`select 1 from human_tasks where dedupe_key like 'brand:%'`;
    expect(tasks).toHaveLength(2);
    await sql`delete from human_tasks`;
    await sql`delete from brands`;
  });

  it('is fully reversible: down to zero leaves an empty schema, then up again', async () => {
    const all = await loadMigrations();
    const reverted = await migrateDown(sql, all.length);
    expect(reverted).toHaveLength(all.length);
    expect(await publicTables()).toEqual([]);
    const fns =
      await sql`select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                          where n.nspname = 'public' and proname = 'set_updated_at'`;
    expect(fns).toHaveLength(0);
    expect(await migrateUp(sql)).toHaveLength(all.length);
  });

  it('refuses to run when an applied migration was edited', async () => {
    await sql`update schema_migrations set checksum = 'tampered' where version = '0001'`;
    await expect(migrateUp(sql)).rejects.toThrow(/edited after being applied/);
  });
});

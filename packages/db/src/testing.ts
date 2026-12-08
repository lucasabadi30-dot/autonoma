import postgres, { type Sql } from 'postgres';
import { migrateUp } from './migrator.js';

export interface TestDatabase {
  sql: Sql;
  url: string;
  drop: () => Promise<void>;
}

/**
 * Create a fresh, migrated throwaway database on the server behind
 * TEST_DATABASE_URL (local Postgres+pgvector or the CI service container).
 */
export async function createTestDatabase(
  adminUrl = process.env.TEST_DATABASE_URL,
): Promise<TestDatabase> {
  if (!adminUrl) throw new Error('TEST_DATABASE_URL is not set');
  const name = `autonoma_t_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const admin = postgres(adminUrl, { max: 1, onnotice: () => {} });
  await admin.unsafe(`create database ${name}`);
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  const sql = postgres(url.toString(), {
    max: 4,
    onnotice: () => {},
    types: { bigint: postgres.BigInt },
  });
  await migrateUp(sql);
  return {
    sql,
    url: url.toString(),
    drop: async () => {
      await sql.end();
      await admin.unsafe(`drop database if exists ${name} with (force)`);
      await admin.end();
    },
  };
}

import { createLogger } from '@autonoma/shared';
import { createSql } from '../client.js';
import { seed } from '../seed.js';

const log = createLogger('db-seed');
const sql = createSql();
try {
  await seed(sql);
  log.info('seed done');
} catch (err) {
  log.error({ err }, 'seed failed');
  process.exitCode = 1;
} finally {
  await sql.end();
}

import { createLogger } from '@autonoma/shared';
import { createSql } from '../client.js';
import { migrateDown, migrateUp } from '../migrator.js';

const log = createLogger('db-migrate');
const [cmd = 'up', stepsArg] = process.argv.slice(2);
const sql = createSql();
try {
  if (cmd === 'up') {
    log.info({ applied: await migrateUp(sql) }, 'migrations applied');
  } else if (cmd === 'down') {
    log.info({ reverted: await migrateDown(sql, Number(stepsArg ?? 1)) }, 'migrations reverted');
  } else {
    throw new Error(`Unknown command ${cmd} (use up | down [steps])`);
  }
} catch (err) {
  log.error({ err }, 'migration failed');
  process.exitCode = 1;
} finally {
  await sql.end();
}

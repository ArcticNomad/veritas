import { db } from './index.js';
import { migrationSource } from './migrations/index.js';

export { migrationSource };

/** Apply pending migrations. Returns names of migrations applied in this run. */
export async function migrate() {
  const [, log] = await db.migrate.latest({ migrationSource, tableName: 'knex_migrations' });
  return log;
}

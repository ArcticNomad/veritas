// Usage: npm run migrate            -> apply pending migrations
//        npm run migrate -- down    -> roll back the last batch
//        npm run migrate -- status
import { db } from './index.js';
import { migrate, migrationSource } from './schema.js';

const cmd = process.argv[2] || 'latest';
try {
  if (cmd === 'latest') {
    const applied = await migrate();
    console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Schema up to date');
  } else if (cmd === 'down') {
    const [batch, log] = await db.migrate.rollback({ migrationSource });
    console.log(`Rolled back batch ${batch}: ${log.join(', ') || 'nothing'}`);
  } else if (cmd === 'status') {
    const [done, pending] = await db.migrate.list({ migrationSource });
    console.log('Applied:', done.map((m) => m.name).join(', ') || '—');
    console.log('Pending:', pending.map((m) => m.file?.name || m.name || m).join(', ') || '—');
  } else {
    console.error(`Unknown command ${cmd}`);
    process.exitCode = 1;
  }
} finally {
  await db.destroy();
}

import http from 'node:http';
import { config } from './config.js';
import { db } from './db/index.js';
import { migrate } from './db/schema.js';
import { attachSocket } from './socket.js';
import { sweepDeadlines, sweepHeartbeats } from './lib/attemptLogic.js';
import { warmup as warmupFace } from './lib/face.js';
import { sweepReleasedMedia } from './lib/privacy.js';

const applied = await migrate();
if (applied.length) console.log(`Migrations applied: ${applied.join(', ')}`);

const { default: app } = await import('./app.js');
const server = http.createServer(app);
await attachSocket(server);

setInterval(() => sweepDeadlines().catch((e) => console.error(e)), 20000).unref();
setInterval(() => sweepHeartbeats().catch((e) => console.error(e)), 15000).unref();
sweepReleasedMedia().catch((e) => console.error(e));
setInterval(() => sweepReleasedMedia().catch((e) => console.error(e)), 5 * 60000).unref();

// Load face models in the background so the first verification isn't slow.
warmupFace().then(() => console.log('Face recognition models loaded')).catch((e) => console.error('Face models failed to load:', e.message));

server.listen(config.port, () => {
  console.log(`Veritas API on http://localhost:${config.port}  (web: ${config.webOrigin}, admin: ${config.adminOrigin})`);
});

const shutdown = async () => {
  server.close();
  await db.destroy();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

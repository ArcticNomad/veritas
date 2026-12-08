// Point the API at a throwaway database + upload dir before any app module loads.
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veritas-test-'));
process.env.SQLITE_FILE = path.join(dir, 'test.sqlite');
process.env.UPLOAD_DIR = path.join(dir, 'uploads');
process.env.WEB_ORIGIN = 'http://web.test';
process.env.ADMIN_ORIGIN = 'http://admin.test';
process.env.REQUIRE_TEACHER_APPROVAL = 'true';

// `node --test` runs each test file in its own process, in parallel. With SQLite every process
// gets its own temp file above; with Postgres they would all share one database and collide
// (same emails, same rows). Give each process a fresh database of its own instead.
// The URL is switched synchronously: sibling modules without top-level await (config.js) may be
// evaluated before this module's `await` resolves. Tests only touch the DB in before() hooks,
// which run after the database below exists.
if (process.env.DATABASE_URL) {
  const adminUrl = process.env.DATABASE_URL;
  const name = `veritas_test_${process.pid}_${Date.now()}`;
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  process.env.DATABASE_URL = url.toString();

  const { default: pg } = await import('pg');
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${name}"`);
  await admin.end();
}

export const tmpDir = dir;

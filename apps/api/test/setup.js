// Point the API at a throwaway SQLite DB + upload dir before any app module loads.
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veritas-test-'));
process.env.SQLITE_FILE = path.join(dir, 'test.sqlite');
process.env.UPLOAD_DIR = path.join(dir, 'uploads');
process.env.WEB_ORIGIN = 'http://web.test';
process.env.ADMIN_ORIGIN = 'http://admin.test';
process.env.REQUIRE_TEACHER_APPROVAL = 'true';
export const tmpDir = dir;

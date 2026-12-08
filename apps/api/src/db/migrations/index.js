/**
 * Ordered list of migrations. Add new files here (never edit an applied migration).
 * A custom migration source keeps this ESM-native and bundler-free.
 */
import * as m001 from './001_initial.js';
import * as m002 from './002_identity_admin.js';
import * as m003 from './003_teaching_tools.js';
import * as m004 from './004_media_retention.js';
import * as m005 from './005_exam_comms.js';

const MIGRATIONS = [m001, m002, m003, m004, m005];

export const migrationSource = {
  getMigrations: async () => MIGRATIONS,
  getMigrationName: (m) => m.name,
  getMigration: async (m) => m,
};

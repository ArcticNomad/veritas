import fs from 'node:fs';
import path from 'node:path';
import knexFactory from 'knex';
import pg from 'pg';
import { config } from '../config.js';
import { ClientNodeSQLite } from './nodeSqliteClient.js';

// Postgres returns BIGINT (int8) as string by default; we store epoch-ms timestamps as bigint.
pg.types.setTypeParser(20, (v) => (v === null ? null : Number(v)));

export const isPg = Boolean(config.databaseUrl);

function makeKnex() {
  if (isPg) {
    return knexFactory({
      client: 'pg',
      connection: config.databaseUrl,
      pool: { min: 2, max: Number(process.env.DB_POOL_MAX || 20) },
    });
  }
  fs.mkdirSync(path.dirname(config.sqliteFile), { recursive: true });
  return knexFactory({
    client: ClientNodeSQLite,
    connection: { filename: config.sqliteFile },
    useNullAsDefault: true,
    pool: {
      min: 1,
      max: 1,
      afterCreate: (conn, done) => {
        conn.pragma('journal_mode = WAL');
        conn.pragma('foreign_keys = ON');
        conn.pragma('busy_timeout = 5000');
        done();
      },
    },
  });
}

export const db = makeKnex();

/** Insert and return the new row id on both SQLite and Postgres. */
export async function insertId(table, row) {
  const res = await db(table).insert(row).returning('id');
  const first = res[0];
  return typeof first === 'object' ? first.id : first;
}

export const now = () => Date.now();

export function parseJson(v, fallback = null) {
  if (v === null || v === undefined || v === '') return fallback;
  if (typeof v === 'object') return v;
  try {
    return JSON.parse(v);
  } catch {
    return fallback;
  }
}

/**
 * Knex client for Node's built-in SQLite (`node:sqlite`, Node ≥ 22.13).
 * Used for local development and demos so the project has no native (C++) dependencies —
 * `npm install` works on Windows/macOS/Linux without build tools. Production uses PostgreSQL.
 *
 * Based on knex's better-sqlite3 client; node:sqlite's DatabaseSync/StatementSync API is very close.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ClientSQLite3 = require('knex/lib/dialects/sqlite3');

// node:sqlite prints an ExperimentalWarning on first load; silence just that one.
const origEmit = process.emitWarning;
process.emitWarning = function emitWarning(warning, ...args) {
  const msg = typeof warning === 'string' ? warning : warning?.message;
  if (msg && msg.includes('SQLite is an experimental feature')) return;
  return origEmit.call(process, warning, ...args);
};

export class ClientNodeSQLite extends ClientSQLite3 {
  _driver() {
    return require('node:sqlite');
  }

  async acquireRawConnection() {
    const { DatabaseSync } = this.driver;
    const db = new DatabaseSync(this.connectionSettings.filename);
    // small compatibility shim used by our pool hook
    db.pragma = (p) => db.exec(`PRAGMA ${p}`);
    return db;
  }

  async destroyRawConnection(connection) {
    connection.close();
  }

  async _query(connection, obj) {
    if (!obj.sql) throw new Error('The query is empty');
    if (!connection) throw new Error('No connection provided');
    const statement = connection.prepare(obj.sql);
    const bindings = this._formatBindings(obj.bindings);
    if (statement.columns().length > 0) {
      obj.response = statement.all(...bindings).map((row) => ({ ...row }));
      return obj;
    }
    const response = statement.run(...bindings);
    obj.response = response;
    obj.context = { lastID: Number(response.lastInsertRowid), changes: Number(response.changes) };
    return obj;
  }

  _formatBindings(bindings) {
    if (!bindings) return [];
    return bindings.map((b) => {
      if (b instanceof Date) return b.valueOf();
      if (typeof b === 'boolean') return Number(b);
      if (b === undefined) return null;
      return b;
    });
  }
}

Object.assign(ClientNodeSQLite.prototype, { driverName: 'node:sqlite' });

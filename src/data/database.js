import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const migrationsDirectory = join(dirname(fileURLToPath(import.meta.url)), '../../migrations');

// One small interface over two drivers, so the rest of the code never knows which one runs:
//   query(sql, params) -> rows        transaction(fn) -> fn(tx) inside BEGIN/COMMIT
//   exec(sql)          -> multi-statement SQL, no parameters (migrations)
//   ping()             -> resolves when the database answers       close()
//
// Production and the codespace use a real PostgreSQL (Neon) through `pg`.
// Tests use PGlite, the same PostgreSQL compiled to WebAssembly and run in memory, so the
// SQL under test is exactly the SQL that runs on Neon.
export async function connectDatabase(url = process.env.DATABASE_URL) {
  if (typeof url !== 'string' || url.length === 0) {
    throw new Error('DATABASE_URL is not set.');
  }
  if (url.startsWith('pglite:')) {
    const { PGlite } = await import('@electric-sql/pglite');
    const location = url.slice('pglite:'.length);
    const client = location === '' || location === 'memory'
      ? await PGlite.create()
      : await PGlite.create(location);
    return wrapPglite(client);
  }
  return wrapPool(new pg.Pool({
    connectionString: withExplicitSslMode(url),
    max: 5,
    connectionTimeoutMillis: 3000,
    idleTimeoutMillis: 30000,
  }));
}

// pg 8 already treats sslmode=require (and prefer, verify-ca) as verify-full, so the server
// certificate is checked, but it prints a SECURITY WARNING at every start because pg 9 will make
// require weaker. Neon's connection strings say require. Spelling out verify-full keeps today's
// behaviour and a clean start-up log. A string that opts into libpq meanings is left alone.
export function withExplicitSslMode(url) {
  if (/[?&]uselibpqcompat=/i.test(url)) return url;
  return url.replace(/([?&]sslmode=)(?:prefer|require|verify-ca)(?=[&#]|$)/, '$1verify-full');
}

export function wrapPglite(client) {
  const asQueryable = (target) => ({
    async query(sql, params = []) {
      return (await target.query(sql, params)).rows;
    },
    async exec(sql) {
      await target.exec(sql);
    },
  });
  return {
    kind: 'pglite',
    ...asQueryable(client),
    async transaction(fn) {
      return client.transaction((tx) => fn(asQueryable(tx)));
    },
    async ping() {
      await client.query('SELECT 1');
    },
    async clone() {
      return wrapPglite(await client.clone());
    },
    async close() {
      await client.close();
    },
  };
}

function wrapPool(pool) {
  // A dropped idle connection must not crash the process; the next query reconnects.
  pool.on('error', (error) => console.error('database pool error:', error.message));
  const asQueryable = (target) => ({
    async query(sql, params = []) {
      return (await target.query(sql, params)).rows;
    },
    async exec(sql) {
      await target.query(sql);
    },
  });
  return {
    kind: 'postgres',
    ...asQueryable(pool),
    async transaction(fn) {
      const connection = await pool.connect();
      try {
        await connection.query('BEGIN');
        const result = await fn(asQueryable(connection));
        await connection.query('COMMIT');
        return result;
      } catch (error) {
        await connection.query('ROLLBACK').catch(() => {});
        throw error;
      } finally {
        connection.release();
      }
    },
    async ping() {
      await pool.query('SELECT 1');
    },
    async close() {
      await pool.end();
    },
  };
}

// Applies every numbered file in migrations/ that this database has not applied yet,
// each inside its own transaction, and records it in schema_migrations.
export async function migrate(database, { log = () => {} } = {}) {
  await database.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  const applied = new Set(
    (await database.query('SELECT name FROM schema_migrations')).map(({ name }) => name),
  );
  const files = readdirSync(migrationsDirectory)
    .filter((name) => /^\d+_.+\.sql$/.test(name))
    .sort();

  const newlyApplied = [];
  for (const name of files) {
    if (applied.has(name)) continue;
    const sql = readFileSync(join(migrationsDirectory, name), 'utf8');
    await database.transaction(async (tx) => {
      await tx.exec(sql);
      await tx.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
    });
    log(`applied migration ${name}`);
    newlyApplied.push(name);
  }
  return newlyApplied;
}

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const migrationsDirectory = join(dirname(fileURLToPath(import.meta.url)), '../../migrations');

export function initializeDatabase(databasePath = 'study.db') {
  const database = new DatabaseSync(databasePath);
  database.exec('PRAGMA foreign_keys = ON');
  database.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);

  const hasUsersTable = database.prepare(
    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'users'",
  ).get();
  const hasBaselineMigration = database.prepare(
    'SELECT 1 FROM schema_migrations WHERE name = ?',
  ).get('001_slice1.sql');

  if (hasUsersTable && !hasBaselineMigration) {
    database.prepare('INSERT INTO schema_migrations (name) VALUES (?)').run('001_slice1.sql');
  }

  const appliedMigrations = new Set(
    database.prepare('SELECT name FROM schema_migrations').all().map(({ name }) => name),
  );
  const migrationFiles = readdirSync(migrationsDirectory)
    .filter((name) => /^\d+_.+\.sql$/.test(name))
    .sort();

  for (const name of migrationFiles) {
    if (appliedMigrations.has(name)) continue;

    database.exec('BEGIN IMMEDIATE');
    try {
      database.exec(readFileSync(join(migrationsDirectory, name), 'utf8'));
      database.prepare('INSERT INTO schema_migrations (name) VALUES (?)').run(name);
      database.exec('COMMIT');
      appliedMigrations.add(name);
    } catch (error) {
      database.exec('ROLLBACK');
      database.close();
      throw error;
    }
  }

  return database;
}

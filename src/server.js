// Entry point: check the environment, connect to the database, apply migrations, listen.
import { fileURLToPath } from 'node:url';
import { createAppServer } from './app.js';
import { ConfigError, loadConfig } from './config.js';
import { connectDatabase, migrate } from './data/database.js';
import { configureSeededStudentPassword } from './services/authService.js';

export { createAppServer };

// Migrations run in the background and retry, so the server still starts (and /health
// can report "db: down") when the database is unreachable at boot.
async function prepareDatabase(db, config, attempt = 1) {
  try {
    await migrate(db, { log: (line) => console.log(line) });
    await configureSeededStudentPassword(db, config.seedStudentPassword);
    console.log('database ready');
  } catch (error) {
    const delay = Math.min(30, 2 ** attempt);
    console.error(`database not ready (${error.message}); retrying in ${delay}s`);
    setTimeout(() => prepareDatabase(db, config, attempt + 1), delay * 1000).unref();
  }
}

export async function start(env = process.env) {
  const config = loadConfig(env);
  const db = await connectDatabase(config.databaseUrl);
  const server = createAppServer({ db, config, googleFetch: globalThis.fetch });
  await new Promise((resolve) => server.listen(config.port, resolve));
  console.log(`Study Groups listening on port ${config.port} (${config.publicBaseUrl})`);
  prepareDatabase(db, config);

  const shutdown = () => server.close(() => db.close().finally(() => process.exit(0)));
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  start().catch((error) => {
    console.error(error instanceof ConfigError ? error.message : error);
    process.exit(1);
  });
}

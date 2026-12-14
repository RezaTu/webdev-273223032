import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { initializeDatabase } from './data/database.js';
import { configureSeededStudentPassword } from './services/authService.js';
import { handleAuthRequest } from './routes/auth.js';
import { handleMembershipRequest } from './routes/membership.js';
import { handleGroupRequest } from './routes/groups.js';

const styles = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'public/styles.css'));

export function createAppServer({
  database = initializeDatabase(process.env.DATABASE_PATH ?? 'study.db'),
  sessionSecret = process.env.SESSION_SECRET
    ?? (process.env.NODE_ENV === 'production' ? null : randomBytes(32).toString('hex')),
  seededStudentPassword = process.env.SEED_STUDENT_PASSWORD,
  googleFetch = globalThis.fetch,
} = {}) {
  if (!sessionSecret) {
    throw new Error('SESSION_SECRET must be configured in production.');
  }
  configureSeededStudentPassword(seededStudentPassword, database);

  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://localhost');
      if (request.method === 'GET' && url.pathname === '/') {
        response.writeHead(302, { Location: '/login' });
        response.end();
        return;
      }

      if (request.method === 'GET' && url.pathname === '/styles.css') {
        response.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
        response.end(styles);
        return;
      }

      if (await handleAuthRequest(request, response, database, sessionSecret, googleFetch)) return;
      if (await handleGroupRequest(request, response, database, sessionSecret)) return;
      if (handleMembershipRequest(request, response, database, sessionSecret)) return;

      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Not found.');
    } catch (error) {
      console.error('Request handler failed:', error.message);
      if (!response.headersSent) {
        response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      response.end('Something went wrong.');
    }
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.env.NODE_ENV === 'production' && !process.env.SESSION_SECRET) {
    throw new Error('SESSION_SECRET must be configured in production.');
  }

  const server = createAppServer();
  const port = Number(process.env.PORT ?? 3000);
  server.listen(port, () => {
    console.log(`Study Groups listening on port ${port}`);
  });
}

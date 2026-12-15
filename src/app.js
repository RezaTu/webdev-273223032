import { createServer } from 'node:http';
import { getSessionUser } from './services/authService.js';
import { ServiceError } from './services/errors.js';
import { apiRoutes } from './routes/api.js';
import { authRoutes } from './routes/auth.js';
import { healthRoutes } from './routes/health.js';
import { HttpError, redirect, sendHtml, sendJson } from './routes/http.js';
import { pageRoutes } from './routes/pages.js';

const routes = [...healthRoutes, ...authRoutes, ...pageRoutes, ...apiRoutes];

function match(route, method, pathname) {
  if (route.method !== method) return null;
  if (typeof route.path === 'string') return route.path === pathname ? [] : null;
  const found = route.path.exec(pathname);
  return found ? found.slice(1) : null;
}

const DB_DOWN_CODES = new Set(['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'EAI_AGAIN', '57P01', '57P03', '08006', '08001']);
function isDatabaseUnavailable(error) {
  return DB_DOWN_CODES.has(error?.code)
    || /Connection terminated|timeout exceeded when trying to connect|connect ECONNREFUSED/i.test(error?.message ?? '');
}

function sendError(res, isApi, statusCode, message) {
  if (res.headersSent) {
    res.end();
  } else if (isApi) {
    sendJson(res, statusCode, { error: message });
  } else {
    sendHtml(res, statusCode, `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${statusCode} | Study Groups</title><link rel="stylesheet" href="/styles.css"></head><body><main class="card"><h1>${statusCode === 404 ? 'Page not found' : 'Something went wrong'}</h1><p>${message}</p><p><a href="/sessions">Back to your sessions</a></p></main></body></html>`);
  }
}

// ctx: { db, config, googleFetch }
export function createApp(ctx) {
  return async function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const isApi = url.pathname.startsWith('/api/') || url.pathname === '/health';
    try {
      for (const route of routes) {
        const params = match(route, req.method, url.pathname);
        if (!params) continue;

        // Authentication happens here, once, before any handler: 401 for the API,
        // a redirect to /login for pages. Authorization ("may you?") is the services' job.
        const user = route.auth || route.path === '/'
          ? await getSessionUser(ctx.db, req.headers.cookie, ctx.config.sessionSecret)
          : null;
        if (route.auth === 'api' && !user) {
          sendJson(res, 401, { error: 'Sign in first.' });
          return;
        }
        if (route.auth === 'page' && !user) {
          redirect(res, '/login');
          return;
        }
        const handled = await route.handler({ ...ctx, req, res, url, params, user });
        if (handled !== false) return;
      }
      sendError(res, isApi, 404, 'Not found');
    } catch (error) {
      if (error instanceof ServiceError || error instanceof HttpError) {
        sendError(res, isApi, error.statusCode, error.message);
      } else if (isDatabaseUnavailable(error)) {
        console.error(`${req.method} ${url.pathname}: database unavailable:`, error.message);
        sendError(res, isApi, 503, 'The database is not reachable right now. Please try again in a minute.');
      } else {
        // The stack trace goes to the server log only; the user gets one sentence.
        console.error(`${req.method} ${url.pathname} failed:`, error);
        sendError(res, isApi, 500, 'Something went wrong on our side. Please try again.');
      }
    }
  };
}

export function createAppServer(ctx) {
  return createServer(createApp(ctx));
}

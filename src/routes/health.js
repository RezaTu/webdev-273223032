import { sendJson } from './http.js';

export const healthRoutes = [
  {
    method: 'GET',
    path: '/health',
    async handler({ res, db }) {
      try {
        await Promise.race([
          db.ping(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('ping timed out')), 2000).unref()),
        ]);
        sendJson(res, 200, { status: 'ok', db: 'ok' }, { 'Cache-Control': 'no-store' });
      } catch (error) {
        console.error('health check: database unreachable:', error.message);
        sendJson(res, 503, { status: 'error', db: 'down' }, { 'Cache-Control': 'no-store' });
      }
    },
  },
];

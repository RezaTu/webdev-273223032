import { readdirSync, readFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { redirect, sendHtml } from './http.js';
import { page } from './views.js';

const publicDirectory = join(dirname(fileURLToPath(import.meta.url)), '../public');
const types = { '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };

// Static files are read once; only these exact names are ever served.
const assets = new Map();
for (const name of readdirSync(publicDirectory)) {
  if (types[extname(name)]) assets.set(`/${name}`, readFileSync(join(publicDirectory, name)));
}

export const pageRoutes = [
  { method: 'GET', path: '/', async handler({ res, user }) { redirect(res, user ? '/sessions' : '/login'); } },
  { method: 'GET', path: '/sessions', auth: 'page', async handler({ res }) { sendHtml(res, 200, page('sessions')); } },
  { method: 'GET', path: '/groups', auth: 'page', async handler({ res }) { sendHtml(res, 200, page('groups')); } },
  {
    method: 'GET',
    path: /^\/groups\/(\d+)$/,
    auth: 'page',
    async handler({ res, params }) { sendHtml(res, 200, page('group', { groupId: params[0] })); },
  },
  {
    method: 'GET',
    path: /^\/[a-z-]+\.(css|js)$/,
    async handler({ res, url }) {
      const body = assets.get(url.pathname);
      if (!body) return false;
      res.writeHead(200, { 'Content-Type': types[extname(url.pathname)], 'Cache-Control': 'no-cache' });
      res.end(body);
      return true;
    },
  },
];

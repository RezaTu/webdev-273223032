// Reads the HTML shells once at start-up. The pages render their data in the browser.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { escapeHtml } from './http.js';

const viewsDirectory = join(dirname(fileURLToPath(import.meta.url)), '../views');
const read = (name) => readFileSync(join(viewsDirectory, name), 'utf8');

const templates = {
  login: read('login.html'),
  sessions: read('sessions.html'),
  groups: read('groups.html'),
  group: read('group.html'),
};

export function loginPage({ googleEnabled = false, error = '' } = {}) {
  return templates.login
    .replace('<!-- login error -->', error
      ? `<p class="form-error" role="alert">${escapeHtml(error)}</p>`
      : '')
    .replace('<!-- google -->', googleEnabled
      ? '<a class="button button-secondary" href="/auth/google">Sign in with Google</a>'
      : '<p class="hint">Sign in with Google is not configured on this server.</p>');
}

export function page(name, values = {}) {
  let html = templates[name];
  for (const [key, value] of Object.entries(values)) {
    html = html.replaceAll(`{{${key}}}`, escapeHtml(value));
  }
  return html;
}

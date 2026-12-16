import {
  authenticateUser,
  clearSessionCookie,
  completeGoogleSignIn,
  createGoogleAuthorization,
  createSessionCookie,
  endSession,
  packOAuthCookie,
  readCookie,
  stateMatches,
  unpackOAuthCookie,
} from '../services/authService.js';
import { readForm, redirect, sendHtml } from './http.js';
import { loginPage } from './views.js';

const OAUTH_COOKIE = 'google_oauth';

function oauthCookie(value, maxAge, secure) {
  return `${OAUTH_COOKIE}=${value}; Path=/auth/google; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

function signedIn(res, ctx, userId, extraCookies = []) {
  redirect(res, '/sessions', 303, {
    'Set-Cookie': [createSessionCookie(userId, ctx.config.sessionSecret, ctx.config.secureCookies), ...extraCookies],
  });
}

export const authRoutes = [
  {
    method: 'GET',
    path: '/login',
    async handler({ res, config }) {
      sendHtml(res, 200, loginPage({ googleEnabled: Boolean(config.googleClientId) }));
    },
  },
  {
    method: 'POST',
    path: '/login',
    async handler(ctx) {
      const { req, res, db, config } = ctx;
      const form = await readForm(req);
      const user = await authenticateUser(db, form.get('email'), form.get('password'));
      if (!user) {
        sendHtml(res, 401, loginPage({
          googleEnabled: Boolean(config.googleClientId),
          error: 'Invalid email or password.',
        }));
        return;
      }
      signedIn(res, ctx, user.id);
    },
  },
  {
    method: 'POST',
    path: '/logout',
    async handler({ req, res, db, config }) {
      await endSession(db, req.headers.cookie, config.sessionSecret);
      redirect(res, '/login', 303, { 'Set-Cookie': clearSessionCookie(config.secureCookies) });
    },
  },
  {
    method: 'GET',
    path: '/auth/google',
    async handler({ res, config }) {
      if (!config.googleClientId || !config.googleClientSecret) {
        sendHtml(res, 503, loginPage({ error: 'Google sign-in is not configured on this server.' }));
        return;
      }
      const { url, state, codeVerifier } = createGoogleAuthorization({
        clientId: config.googleClientId,
        redirectUri: `${config.publicBaseUrl}/auth/google/callback`,
      });
      redirect(res, url, 302, {
        'Set-Cookie': oauthCookie(packOAuthCookie({ state, codeVerifier }, config.sessionSecret), 600, config.secureCookies),
      });
    },
  },
  {
    method: 'GET',
    path: '/auth/google/callback',
    async handler(ctx) {
      const { req, res, db, config, url } = ctx;
      const failed = (message, status = 401) => sendHtml(res, status, loginPage({
        googleEnabled: true, error: message,
      }), { 'Set-Cookie': oauthCookie('', 0, config.secureCookies) });

      const saved = unpackOAuthCookie(readCookie(req.headers.cookie, OAUTH_COOKIE), config.sessionSecret);
      if (!saved || !stateMatches(saved.state, url.searchParams.get('state'))) {
        failed('Google sign-in expired or was tampered with. Please try again.', 400);
        return;
      }
      let user;
      try {
        user = await completeGoogleSignIn(db, {
          code: url.searchParams.get('code'),
          codeVerifier: saved.codeVerifier,
          redirectUri: `${config.publicBaseUrl}/auth/google/callback`,
          clientId: config.googleClientId,
          clientSecret: config.googleClientSecret,
        }, ctx.googleFetch);
      } catch (error) {
        console.error('Google sign-in failed:', error.message);
        failed('Google sign-in is temporarily unavailable. Please use your password.', 503);
        return;
      }
      if (!user) {
        failed('Google sign-in could not be completed. Your Google address must be verified.');
        return;
      }
      signedIn(res, ctx, user.id, [oauthCookie('', 0, config.secureCookies)]);
    },
  },
];

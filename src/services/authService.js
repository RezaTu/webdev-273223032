import bcrypt from 'bcryptjs';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  findByEmail,
  findByGoogleId,
  findById,
  insertGoogleUser,
  linkGoogleAccount,
  setPasswordHashIfMissing,
} from '../data/userData.js';
import { insertRevokedSession, isSessionRevoked } from '../data/revokedSessionData.js';

export const SEEDED_STUDENT_EMAILS = ['student@example.com', 'student2@example.com'];
export const SESSION_COOKIE = 'study_session';
const SESSION_LIFETIME_SECONDS = 60 * 60 * 24;
const MCP_TOKEN_LIFETIME_SECONDS = 60 * 60 * 24 * 30;

export async function authenticateUser(db, email, password) {
  if (typeof email !== 'string' || typeof password !== 'string') return null;
  const user = await findByEmail(db, email.trim());
  if (!user?.password_hash || !(await bcrypt.compare(password, user.password_hash))) {
    return null;
  }
  return { id: user.id, email: user.email };
}

// The seeded accounts ship without a password. Setting SEED_STUDENT_PASSWORD stores its
// bcrypt hash once; the readable password never reaches the database or the repository.
export async function configureSeededStudentPassword(db, password) {
  if (typeof password !== 'string' || password.length === 0) return false;
  const hash = await bcrypt.hash(password, 12);
  for (const email of SEEDED_STUDENT_EMAILS) {
    await setPasswordHashIfMissing(db, email, hash);
  }
  return true;
}

function sign(payload, secret) {
  return createHmac('sha256', secret).update(payload).digest('base64url');
}

function signatureMatches(payload, signature, secret) {
  const expected = Buffer.from(sign(payload, secret));
  const received = Buffer.from(signature);
  return expected.length === received.length && timingSafeEqual(expected, received);
}

// A token is "<userId>.<expiresAt>.<hmac>". The same format serves the browser cookie
// and the MCP token, so both carry exactly one user and expire.
export function createSessionToken(userId, secret, lifetimeSeconds = SESSION_LIFETIME_SECONDS) {
  const payload = `${userId}.${Math.floor(Date.now() / 1000) + lifetimeSeconds}`;
  return `${payload}.${sign(payload, secret)}`;
}

export function verifySessionToken(token, secret) {
  return readSessionToken(token, secret)?.userId ?? null;
}

function readSessionToken(token, secret) {
  if (typeof token !== 'string') return null;
  const [userIdText, expiresAtText, signature, ...rest] = token.trim().split('.');
  if (!userIdText || !expiresAtText || !signature || rest.length > 0) return null;
  if (!signatureMatches(`${userIdText}.${expiresAtText}`, signature, secret)) return null;
  const userId = Number(userIdText);
  const expiresAt = Number(expiresAtText);
  if (!Number.isSafeInteger(userId) || userId < 1) return null;
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= Math.floor(Date.now() / 1000)) return null;
  return { userId, expiresAt };
}

function tokenHash(token) {
  return createHash('sha256').update(token.trim()).digest('hex');
}

export function createSessionCookie(userId, secret, secure = false) {
  const token = createSessionToken(userId, secret);
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_LIFETIME_SECONDS}${secure ? '; Secure' : ''}`;
}

export function clearSessionCookie(secure = false) {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`;
}

export function readCookie(cookieHeader, name) {
  if (typeof cookieHeader !== 'string') return null;
  const prefix = `${name}=`;
  const found = cookieHeader.split(';').map((part) => part.trim()).find((part) => part.startsWith(prefix));
  return found ? found.slice(prefix.length) : null;
}

// A signed-out token is refused even though its signature and expiry are still good (R2).
export async function getSessionUser(db, cookieHeader, secret) {
  const token = readCookie(cookieHeader, SESSION_COOKIE);
  const session = readSessionToken(token, secret);
  if (!session || await isSessionRevoked(db, tokenHash(token))) return null;
  return findById(db, session.userId);
}

// Sign-out: remember the token as revoked until it would have expired anyway, so a copy
// of the cookie stops working too, not just the browser that clicked "Sign out".
export async function endSession(db, cookieHeader, secret) {
  const token = readCookie(cookieHeader, SESSION_COOKIE);
  const session = readSessionToken(token, secret);
  if (!session) return false;
  await insertRevokedSession(db, tokenHash(token), session.expiresAt);
  return true;
}

// MCP: the token in MCP_TOKEN is a signed session token, minted by `npm run mcp:token`.
export function createMcpToken(userId, secret) {
  return createSessionToken(userId, secret, MCP_TOKEN_LIFETIME_SECONDS);
}

export async function resolveMcpCaller(db, token, secret) {
  if (!secret) return null;
  const userId = verifySessionToken(token, secret);
  return userId === null ? null : findById(db, userId);
}

// ---- Sign in with Google: authorization-code flow with state and PKCE ------------------

function base64url(buffer) {
  return buffer.toString('base64url');
}

export function createGoogleAuthorization({ clientId, redirectUri }) {
  const state = base64url(randomBytes(16));
  const codeVerifier = base64url(randomBytes(32));
  const codeChallenge = base64url(createHash('sha256').update(codeVerifier).digest());
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString();
  return { url: url.toString(), state, codeVerifier };
}

// The state and verifier travel in a short-lived signed cookie between the two requests.
export function packOAuthCookie({ state, codeVerifier }, secret) {
  const payload = `${state}.${codeVerifier}`;
  return `${payload}.${sign(payload, secret)}`;
}

export function unpackOAuthCookie(value, secret) {
  if (typeof value !== 'string') return null;
  const [state, codeVerifier, signature, ...rest] = value.split('.');
  if (!state || !codeVerifier || !signature || rest.length > 0) return null;
  if (!signatureMatches(`${state}.${codeVerifier}`, signature, secret)) return null;
  return { state, codeVerifier };
}

export function stateMatches(expected, received) {
  if (typeof expected !== 'string' || typeof received !== 'string') return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(received);
  return a.length === b.length && timingSafeEqual(a, b);
}

// One person, one account: matched on Google's id first, then on an address Google has
// verified. An unverified address is never linked to an existing account.
export async function linkGoogleIdentity(db, profile) {
  const googleId = typeof profile?.googleId === 'string' ? profile.googleId.trim() : '';
  if (!googleId) return null;

  const byGoogleId = await findByGoogleId(db, googleId);
  if (byGoogleId) return byGoogleId;

  if (profile.emailVerified !== true || typeof profile.email !== 'string') return null;
  const email = profile.email.trim();
  const byEmail = await findByEmail(db, email);
  if (!byEmail) return insertGoogleUser(db, email, googleId);

  await linkGoogleAccount(db, byEmail.id, googleId);
  return { id: byEmail.id, email: byEmail.email };
}

export async function completeGoogleSignIn(db, {
  code, codeVerifier, redirectUri, clientId, clientSecret,
}, fetchImpl = globalThis.fetch, timeoutMs = 5000) {
  if (!clientId || !clientSecret || !code || !codeVerifier) return null;
  const signal = AbortSignal.timeout(timeoutMs);
  const tokenResponse = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      code_verifier: codeVerifier,
    }),
    signal,
  });
  if (!tokenResponse.ok) return null;
  const tokens = await tokenResponse.json();

  const profileResponse = await fetchImpl('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
    signal,
  });
  if (!profileResponse.ok) return null;
  const profile = await profileResponse.json();
  return linkGoogleIdentity(db, {
    googleId: profile.sub,
    email: profile.email,
    emailVerified: profile.email_verified === true,
  });
}

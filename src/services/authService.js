import bcrypt from 'bcryptjs';
import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  findByEmail,
  findById,
  findByGoogleId,
  linkGoogleAccount,
  setPasswordHash,
} from '../data/userData.js';

const seededStudentEmail = 'student@example.com';
const sessionCookieName = 'study_session';
const sessionLifetimeSeconds = 60 * 60 * 24;

export async function authenticateUser(email, password, database) {
  if (typeof email !== 'string' || typeof password !== 'string') return null;

  const user = findByEmail(database, email.trim());
  if (!user?.password_hash || !(await bcrypt.compare(password, user.password_hash))) {
    return null;
  }

  return { id: user.id, email: user.email };
}

export function configureSeededStudentPassword(password, database) {
  if (typeof password !== 'string' || password.length === 0) return;

  const user = findByEmail(database, seededStudentEmail);
  if (user && !user.password_hash) {
    setPasswordHash(database, seededStudentEmail, bcrypt.hashSync(password, 12));
  }
}

export function createSessionCookie(userId, secret, secure = false) {
  const expiresAt = Math.floor(Date.now() / 1000) + sessionLifetimeSeconds;
  const payload = `${userId}.${expiresAt}`;
  const signature = sign(payload, secret);
  const secureAttribute = secure ? '; Secure' : '';

  return `${sessionCookieName}=${payload}.${signature}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${sessionLifetimeSeconds}${secureAttribute}`;
}

export function getSessionUserId(cookieHeader, secret) {
  const token = cookieHeader
    ?.split(';')
    .map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith(`${sessionCookieName}=`))
    ?.slice(sessionCookieName.length + 1);
  if (!token) return null;

  const [userIdText, expiresAtText, signature, ...rest] = token.split('.');
  if (!userIdText || !expiresAtText || !signature || rest.length > 0) return null;

  const payload = `${userIdText}.${expiresAtText}`;
  const expected = Buffer.from(sign(payload, secret));
  const received = Buffer.from(signature);
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;

  const userId = Number(userIdText);
  const expiresAt = Number(expiresAtText);
  if (!Number.isSafeInteger(userId) || userId < 1) return null;
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= Math.floor(Date.now() / 1000)) return null;
  return userId;
}

export function linkGoogleIdentity(database, profile) {
  if (!profile || typeof profile.googleId !== 'string'
    || profile.googleId.trim().length === 0) {
    return null;
  }

  const byGoogleId = findByGoogleId(database, profile.googleId.trim());
  if (byGoogleId) return { id: byGoogleId.id, email: byGoogleId.email };

  if (profile.emailVerified !== true || typeof profile.email !== 'string') {
    return null;
  }

  const byEmail = findByEmail(database, profile.email.trim());
  if (!byEmail) {
    const insert = database.prepare(`
      INSERT INTO users (email, password_hash, google_id, email_verified)
      VALUES (?, NULL, ?, 1)
    `).run(profile.email.trim(), profile.googleId.trim());
    return { id: Number(insert.lastInsertRowid), email: profile.email.trim() };
  }

  linkGoogleAccount(database, byEmail.id, profile.googleId.trim());
  return { id: byEmail.id, email: byEmail.email };
}

export async function completeGoogleSignIn(
  database,
  code,
  redirectUri,
  fetchImpl = globalThis.fetch,
) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const tokenResponse = await fetchImpl(
      'https://oauth2.googleapis.com/token',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
        signal: controller.signal,
      },
    );
    if (!tokenResponse.ok) return null;

    const tokens = await tokenResponse.json();
    const profileResponse = await fetchImpl(
      'https://openidconnect.googleapis.com/v1/userinfo',
      {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
        signal: controller.signal,
      },
    );
    if (!profileResponse.ok) return null;

    const profile = await profileResponse.json();
    return linkGoogleIdentity(database, {
      googleId: profile.sub,
      email: profile.email,
      emailVerified: profile.email_verified === true,
    });
  } finally {
    clearTimeout(timeout);
  }
}

export function resolveMcpCaller(token, database) {
  if (typeof token !== 'string' || token.trim().length === 0) return null;
  const userId = Number(token.trim());
  if (!Number.isSafeInteger(userId) || userId < 1) return null;
  return findById(database, userId);
}

function sign(payload, secret) {
  return createHmac('sha256', secret).update(payload).digest('base64url');
}

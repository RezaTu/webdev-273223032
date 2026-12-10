import bcrypt from 'bcryptjs';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { findByEmail, setPasswordHash } from '../data/userData.js';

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

function sign(payload, secret) {
  return createHmac('sha256', secret).update(payload).digest('base64url');
}

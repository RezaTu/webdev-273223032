// Every environment variable the app reads, in one place. Documented in .env.example.

export const REQUIRED_VARIABLES = ['DATABASE_URL', 'SESSION_SECRET'];

export class ConfigError extends Error {}

export function loadConfig(env = process.env) {
  for (const name of REQUIRED_VARIABLES) {
    if (typeof env[name] !== 'string' || env[name].trim() === '') {
      throw new ConfigError(`missing ${name}: see .env.example`);
    }
  }
  const port = Number(env.PORT || 3000);
  const publicBaseUrl = (env.PUBLIC_BASE_URL || `http://localhost:${port}`).replace(/\/$/, '');
  return {
    port,
    databaseUrl: env.DATABASE_URL.trim(),
    sessionSecret: env.SESSION_SECRET.trim(),
    publicBaseUrl,
    // Cookies are marked Secure whenever the public address is https (Render, codespace).
    secureCookies: publicBaseUrl.startsWith('https://'),
    googleClientId: env.GOOGLE_CLIENT_ID || '',
    googleClientSecret: env.GOOGLE_CLIENT_SECRET || '',
    seedStudentPassword: env.SEED_STUDENT_PASSWORD || '',
  };
}

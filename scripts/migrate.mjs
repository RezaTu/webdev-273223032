// Applies pending migrations to DATABASE_URL and exits.   npm run migrate
import { connectDatabase, migrate } from '../src/data/database.js';

if (!process.env.DATABASE_URL) {
  console.error('missing DATABASE_URL: see .env.example');
  process.exit(1);
}
const db = await connectDatabase(process.env.DATABASE_URL);
try {
  const applied = await migrate(db, { log: (line) => console.log(line) });
  console.log(applied.length ? `${applied.length} migration(s) applied` : 'database is up to date');
} finally {
  await db.close();
}

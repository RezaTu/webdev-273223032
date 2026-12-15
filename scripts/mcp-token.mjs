// Prints an MCP_TOKEN for one user: a token signed with SESSION_SECRET, valid for 30 days.
//   npm run mcp:token -- student@example.com
// It grants exactly what that user may do through the API, nothing more.
import { connectDatabase } from '../src/data/database.js';
import { findByEmail } from '../src/data/userData.js';
import { createMcpToken } from '../src/services/authService.js';

const email = process.argv[2];
if (!email || !process.env.SESSION_SECRET || !process.env.DATABASE_URL) {
  console.error('usage: npm run mcp:token -- <email>   (needs DATABASE_URL and SESSION_SECRET)');
  process.exit(1);
}
const db = await connectDatabase(process.env.DATABASE_URL);
const user = await findByEmail(db, email);
await db.close();
if (!user) {
  console.error(`no user with the email ${email}`);
  process.exit(1);
}
console.log(createMcpToken(user.id, process.env.SESSION_SECRET));

import readline from 'node:readline';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { connectDatabase, migrate } from '../src/data/database.js';
import { resolveMcpCaller } from '../src/services/authService.js';
import { joinMembership, listOpenGroups } from '../src/services/membershipService.js';
import { getMyUpcomingSessions } from '../src/services/sessionService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const lectures = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'lectures.json'), 'utf8'),
);

const tools = [
  {
    name: 'find_lecture',
    description: 'Return the title and topics of one course lecture by its number, 1 to 12. Use it when asked what a lecture covers. Returns one line of text.',
    inputSchema: {
      type: 'object',
      properties: { number: { type: 'integer', description: 'Lecture number, 1 to 12' } },
      required: ['number'],
    },
  },
  {
    name: 'list_lectures',
    description: 'List the number and title of every course lecture. Use it when asked which lectures exist or in what order they come. Returns one line per lecture.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'list_open_groups',
    description: 'List the study groups the signed-in student could join: course code, title, member count and places left. Use it before join_study_group to find a group id.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'my_upcoming_sessions',
    description: 'List the future study sessions, with time, length and place, of every group the signed-in student belongs to, soonest first.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'join_study_group',
    description: 'Join a study group as the signed-in student. Refuses with "This group is full" when no place is left, and when the student is already a member.',
    inputSchema: {
      type: 'object',
      properties: { groupId: { type: 'integer', description: 'Study group id, from list_open_groups' } },
      required: ['groupId'],
    },
  },
];

const projectTools = new Set(['list_open_groups', 'my_upcoming_sessions', 'join_study_group']);

function textResult(id, text, isError = false) {
  return {
    jsonrpc: '2.0',
    id,
    result: { content: [{ type: 'text', text }], isError },
  };
}

// The project tools reach the same service functions the HTTP routes call, as the user
// whose signed token is in MCP_TOKEN (mint one with `npm run mcp:token -- <email>`).
// The database is opened on the first project tool call, so the handshake and the
// lecture tools work without one.
export function createMcpHandler({
  database,
  openDatabase = async () => {
    const db = await connectDatabase(process.env.DATABASE_URL);
    await migrate(db);
    return db;
  },
  mcpToken = process.env.MCP_TOKEN,
  sessionSecret = process.env.SESSION_SECRET,
  services = { resolveMcpCaller, getMyUpcomingSessions, joinMembership, listOpenGroups },
} = {}) {
  let dbPromise = database ? Promise.resolve(database) : null;
  const db = () => (dbPromise ??= openDatabase());

  return async function handle(msg) {
    if (msg.method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id: msg.id,
        result: {
          protocolVersion: msg.params?.protocolVersion ?? '2025-11-25',
          capabilities: { tools: {} },
          serverInfo: { name: 'study-groups', version: '1.0.0' },
        },
      };
    }
    if (msg.method === 'notifications/initialized') return null;
    if (msg.method === 'tools/list') {
      return { jsonrpc: '2.0', id: msg.id, result: { tools } };
    }
    if (msg.method !== 'tools/call') {
      if (msg.id !== undefined) {
        return { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Unknown method: ' + msg.method } };
      }
      return null;
    }

    const name = msg.params?.name;
    const args = msg.params?.arguments ?? {};
    if (name === 'find_lecture') {
      const lecture = lectures.find((item) => item.number === args.number);
      if (!lecture) {
        return textResult(msg.id, 'There is no lecture ' + args.number + '. The course has lectures 1 to 12.', true);
      }
      return textResult(msg.id, 'Lecture ' + lecture.number + ': ' + lecture.title + '. Topics: ' + lecture.topics, false);
    }
    if (name === 'list_lectures') {
      return textResult(msg.id, lectures.map((item) => item.number + '. ' + item.title).join('\n'));
    }
    if (!projectTools.has(name)) {
      return { jsonrpc: '2.0', id: msg.id, error: { code: -32602, message: 'Unknown tool: ' + name } };
    }

    try {
      const database = await db();
      const user = await services.resolveMcpCaller(database, mcpToken, sessionSecret);
      if (!user) {
        return textResult(msg.id, 'Unauthorized: MCP_TOKEN is missing, expired or not signed by this server.', true);
      }
      if (name === 'list_open_groups') {
        return textResult(msg.id, JSON.stringify(await services.listOpenGroups(database, user.id)));
      }
      if (name === 'my_upcoming_sessions') {
        return textResult(msg.id, JSON.stringify(await services.getMyUpcomingSessions(database, user.id)));
      }
      const groupId = Number(args.groupId);
      if (!Number.isSafeInteger(groupId) || groupId < 1) {
        return textResult(msg.id, 'groupId must be a positive whole number.', true);
      }
      return textResult(msg.id, JSON.stringify(await services.joinMembership(database, user.id, groupId)));
    } catch (error) {
      // A service refusal (full group, already a member) carries the same message the API returns.
      return textResult(msg.id, error.statusCode ? error.message : 'The tool failed: ' + error.message, true);
    }
  };
}

const isMain = process.argv[1]
  && pathToFileURL(process.argv[1]).href === import.meta.url;

if (isMain) {
  const handleMessage = createMcpHandler();
  const lines = readline.createInterface({ input: process.stdin });
  lines.on('line', async (line) => {
    console.error('got: ' + line);
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) + '\n');
      return;
    }
    const reply = await handleMessage(msg);
    if (reply) process.stdout.write(JSON.stringify(reply) + '\n');
  });
}

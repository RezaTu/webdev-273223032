import readline from 'node:readline';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { initializeDatabase } from '../src/data/database.js';
import { resolveMcpCaller } from '../src/services/authService.js';
import {
  getMyUpcomingSessions,
  joinMembership,
  listOpenGroups,
} from '../src/services/membershipService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const lectures = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'lectures.json'), 'utf8'),
);

const tools = [
  {
    name: 'find_lecture',
    description: 'Return the title and topics of one course lecture by its number, 1 to 12.',
    inputSchema: {
      type: 'object',
      properties: { number: { type: 'integer', description: 'Lecture number, 1 to 12' } },
      required: ['number'],
    },
  },
  {
    name: 'list_lectures',
    description: 'List the number and title of every course lecture in the project.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'list_open_groups',
    description: 'List open study groups with course codes, member counts, and remaining spots.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'my_upcoming_sessions',
    description: 'List future study sessions for groups that the signed-in student belongs to.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'join_study_group',
    description: 'Join an open study group as the signed-in caller and enforce membership capacity.',
    inputSchema: {
      type: 'object',
      properties: { groupId: { type: 'integer', description: 'Study group ID' } },
      required: ['groupId'],
    },
  },
];

function textResult(id, text, isError = false) {
  return {
    jsonrpc: '2.0',
    id,
    result: { content: [{ type: 'text', text }], isError },
  };
}

export function createMcpHandler({
  database,
  mcpToken = process.env.MCP_TOKEN,
  services = {
    resolveMcpCaller,
    getMyUpcomingSessions,
    joinMembership,
    listOpenGroups,
  },
} = {}) {
  const db = database ?? initializeDatabase(process.env.DATABASE_PATH ?? 'study.db');

  function caller() {
    return services.resolveMcpCaller(mcpToken, db);
  }

  return function handle(msg) {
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
    if (!['list_open_groups', 'my_upcoming_sessions', 'join_study_group'].includes(name)) {
      return { jsonrpc: '2.0', id: msg.id, error: { code: -32602, message: 'Unknown tool: ' + name } };
    }

    const user = caller();
    if (!user) {
      return textResult(msg.id, 'Unauthorized: a valid MCP caller token is required.', true);
    }

    try {
      if (name === 'list_open_groups') {
        const groups = services.listOpenGroups(db);
        return textResult(msg.id, JSON.stringify(groups));
      }
      if (name === 'my_upcoming_sessions') {
        const sessions = services.getMyUpcomingSessions(db, user.id);
        return textResult(msg.id, JSON.stringify(sessions));
      }
      if (name === 'join_study_group') {
        const groupId = Number(args.groupId);
        if (!Number.isSafeInteger(groupId) || groupId < 1) {
          return textResult(msg.id, 'Group not found.', true);
        }
        const result = services.joinMembership(db, user.id, groupId);
        return textResult(msg.id, JSON.stringify({ joined: true, result }));
      }
      return { jsonrpc: '2.0', id: msg.id, error: { code: -32602, message: 'Unknown tool: ' + name } };
    } catch (error) {
      return textResult(msg.id, error.message || 'The MCP tool failed.', true);
    }
  };
}

export function handle(msg, options) {
  return (handle._handler ??= createMcpHandler(options))(msg);
}

const isMain = process.argv[1]
  && pathToFileURL(process.argv[1]).href === import.meta.url;

if (isMain) {
  const handleMessage = createMcpHandler();
  const lines = readline.createInterface({ input: process.stdin });
  lines.on('line', (line) => {
    const reply = handleMessage(JSON.parse(line));
    if (reply) process.stdout.write(JSON.stringify(reply) + '\n');
  });
}

import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createMcpHandler } from '../mcp-server/server.js';
import { createMcpToken } from '../src/services/authService.js';
import { SECRET, STUDENT, closeTemplate, count, freshDb, withDb } from './helpers.js';

after(closeTemplate);

const call = (handle, name, args = {}) => handle({
  jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args },
});
const text = (reply) => reply.result.content[0].text;

test('AC-8 the project tools are listed and act as the token owner through the services', async () => {
  await withDb(async (db) => {
    const handle = createMcpHandler({ database: db, mcpToken: createMcpToken(STUDENT, SECRET), sessionSecret: SECRET });
    const listed = await handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    const names = listed.result.tools.map((tool) => tool.name);
    for (const name of ['find_lecture', 'list_lectures', 'list_open_groups', 'my_upcoming_sessions', 'join_study_group']) {
      assert.ok(names.includes(name), name);
    }
    for (const tool of listed.result.tools) assert.ok(tool.description.length >= 20);

    const open = await call(handle, 'list_open_groups');
    assert.equal(open.result.isError, false);
    assert.deepEqual(JSON.parse(text(open)).map((g) => g.id), [3]);

    const sessions = await call(handle, 'my_upcoming_sessions');
    assert.equal(JSON.parse(text(sessions)).length, 3);

    const joined = await call(handle, 'join_study_group', { groupId: 3 });
    assert.equal(joined.result.isError, false);
    assert.equal(await count(db, 'memberships WHERE user_id = 1 AND group_id = 3'), 1);
  });
});

test('AC-8 joining a full group over MCP returns the API message and changes nothing', async () => {
  await withDb(async (db) => {
    await db.query('INSERT INTO memberships (user_id, group_id) VALUES (1, 3)'); // group 3 is now full
    const [row] = await db.query("INSERT INTO users (email) VALUES ('mcp@example.com') RETURNING id");
    const handle = createMcpHandler({ database: db, mcpToken: createMcpToken(row.id, SECRET), sessionSecret: SECRET });
    const before = await count(db, 'memberships');
    const reply = await call(handle, 'join_study_group', { groupId: 3 });
    assert.equal(reply.result.isError, true);
    assert.equal(text(reply), 'This group is full');
    assert.equal(await count(db, 'memberships'), before);
    const bad = await call(handle, 'join_study_group', { groupId: 'three' });
    assert.equal(bad.result.isError, true);
  });
});

test('AC-8 a missing or forged token is refused before any service call', async () => {
  let serviceCalls = 0;
  const services = {
    resolveMcpCaller: async () => null,
    listOpenGroups: async () => { serviceCalls += 1; return []; },
    getMyUpcomingSessions: async () => { serviceCalls += 1; return []; },
    joinMembership: async () => { serviceCalls += 1; return {}; },
  };
  const handle = createMcpHandler({ database: {}, mcpToken: 'forged', sessionSecret: SECRET, services });
  for (const name of ['list_open_groups', 'my_upcoming_sessions', 'join_study_group']) {
    const reply = await call(handle, name, { groupId: 1 });
    assert.equal(reply.result.isError, true);
    assert.match(text(reply), /Unauthorized/);
  }
  assert.equal(serviceCalls, 0);
});

test('the MCP server opens the database only when a project tool needs it', async () => {
  let opened = 0;
  const db = await freshDb();
  try {
    const handle = createMcpHandler({
      openDatabase: async () => { opened += 1; return db; },
      mcpToken: createMcpToken(STUDENT, SECRET),
      sessionSecret: SECRET,
    });
    await handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } });
    assert.equal(text(await call(handle, 'find_lecture', { number: 5 })).startsWith('Lecture 5:'), true);
    assert.equal(opened, 0);
    await call(handle, 'list_open_groups');
    await call(handle, 'my_upcoming_sessions');
    assert.equal(opened, 1);
  } finally {
    await db.close();
  }
});

test('the MCP protocol answers: handshake, notification, errors', async () => {
  const handle = createMcpHandler({ database: {} });
  const init = await handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } });
  assert.equal(init.result.serverInfo.name, 'study-groups');
  assert.deepEqual(init.result.capabilities, { tools: {} });
  assert.equal(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  assert.equal(await handle({ jsonrpc: '2.0', method: 'notifications/other' }), null);
  assert.equal((await handle({ jsonrpc: '2.0', id: 2, method: 'nope' })).error.code, -32601);
  assert.equal((await call(handle, 'no_such_tool')).error.code, -32602);
  assert.equal((await call(handle, 'find_lecture', { number: 99 })).result.isError, true);
  assert.match(text(await call(handle, 'list_lectures')), /^1\. /);
});

test('a database failure inside a tool is a tool error, not a crash', async () => {
  const handle = createMcpHandler({
    openDatabase: async () => { throw new Error('connect ECONNREFUSED'); },
  });
  const reply = await call(handle, 'list_open_groups');
  assert.equal(reply.result.isError, true);
  assert.match(text(reply), /ECONNREFUSED/);
});

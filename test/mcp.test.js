import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initializeDatabase } from '../src/data/database.js';
import { createMcpHandler } from '../mcp-server/server.js';
import {
  joinMembership,
  listOpenGroups,
  getMyUpcomingSessions,
} from '../src/services/membershipService.js';
import { resolveMcpCaller } from '../src/services/authService.js';

test('AC-8 MCP tool list and caller-aware project tools are exposed', () => {
  const database = initializeDatabase(':memory:');
  try {
    const handle = createMcpHandler({ database, mcpToken: '1' });
    const listed = handle({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
    });
    const names = listed.result.tools.map((tool) => tool.name);
    assert.ok(names.includes('list_open_groups'));
    assert.ok(names.includes('my_upcoming_sessions'));
    assert.ok(names.includes('join_study_group'));

    const open = handle({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'list_open_groups', arguments: {} },
    });
    assert.equal(open.result.isError, false);
  } finally {
    database.close();
  }
});

test('AC-8 MCP tools reject an invalid caller before service calls', () => {
  let openCalls = 0;
  let sessionCalls = 0;
  let joinCalls = 0;
  const database = initializeDatabase(':memory:');
  try {
    const handle = createMcpHandler({
      database,
      mcpToken: 'not-a-user',
      services: {
        resolveMcpCaller,
        listOpenGroups() { openCalls += 1; return []; },
        getMyUpcomingSessions() { sessionCalls += 1; return []; },
        joinMembership() { joinCalls += 1; return { joined: true }; },
      },
    });

    for (const name of ['list_open_groups', 'my_upcoming_sessions', 'join_study_group']) {
      const response = handle({
        jsonrpc: '2.0',
        id: name,
        method: 'tools/call',
        params: { name, arguments: { groupId: 1 } },
      });
      assert.equal(response.result.isError, true);
      assert.match(response.result.content[0].text, /Unauthorized/);
    }
    assert.equal(openCalls, 0);
    assert.equal(sessionCalls, 0);
    assert.equal(joinCalls, 0);
  } finally {
    database.close();
  }
});

test('AC-8 MCP tools call existing services with the resolved caller', () => {
  const database = initializeDatabase(':memory:');
  const calls = [];
  try {
    const handle = createMcpHandler({
      database,
      mcpToken: '1',
      services: {
        resolveMcpCaller,
        listOpenGroups(...args) {
          calls.push(['listOpenGroups', ...args]);
          return listOpenGroups(...args);
        },
        getMyUpcomingSessions(...args) {
          calls.push(['getMyUpcomingSessions', ...args]);
          return getMyUpcomingSessions(...args);
        },
        joinMembership(...args) {
          calls.push(['joinMembership', ...args]);
          return joinMembership(...args);
        },
      },
    });

    handle({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'list_open_groups', arguments: {} },
    });
    handle({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'my_upcoming_sessions', arguments: {} },
    });
    const joinResponse = handle({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'join_study_group', arguments: { groupId: 1 } },
    });
    assert.equal(joinResponse.result.isError, true);
    assert.match(joinResponse.result.content[0].text, /Already a member/);

    assert.deepEqual(calls.map((call) => call[0]), [
      'listOpenGroups',
      'getMyUpcomingSessions',
      'joinMembership',
    ]);
  } finally {
    database.close();
  }
});

test('AC-8 MCP join full group returns the REST refusal and leaves membership unchanged', () => {
  const database = initializeDatabase(':memory:');
  try {
    database.prepare(
      'INSERT INTO users (email, password_hash, email_verified) VALUES (?, NULL, 1)',
    ).run('mcp-full@example.com');
    const user = database.prepare(
      'SELECT id FROM users WHERE email = ?',
    ).get('mcp-full@example.com');
    database.prepare('UPDATE groups SET capacity = 1 WHERE id = 1').run();

    const handle = createMcpHandler({
      database,
      mcpToken: String(user.id),
      services: {
        resolveMcpCaller,
        listOpenGroups,
        getMyUpcomingSessions,
        joinMembership,
      },
    });
    const countBefore = database.prepare(
      'SELECT COUNT(*) AS count FROM memberships WHERE user_id = ? AND group_id = 1',
    ).get(user.id).count;

    const response = handle({
      jsonrpc: '2.0',
      id: 9,
      method: 'tools/call',
      params: { name: 'join_study_group', arguments: { groupId: 1 } },
    });

    assert.equal(response.result.isError, true);
    assert.equal(response.result.content[0].text, 'This group is full.');
    const countAfter = database.prepare(
      'SELECT COUNT(*) AS count FROM memberships WHERE user_id = ? AND group_id = 1',
    ).get(user.id).count;
    assert.equal(countAfter, countBefore);
  } finally {
    database.close();
  }
});

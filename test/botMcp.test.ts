import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  argsLine, botToolGate, capText, distinctTools, fillSecrets, mcpStatusOf, mcpText, mcpToolNames, needsRestart, resolveServer, sameEndpoint, serverBot, serverKind, serverSecrets, serversKey,
  serverTools, sessionName, toolAllowed, type McpServerDef,
} from '../src/shared/botMcp';

const cmd: McpServerDef = { command: 'npx', args: ['-y', '@sentry/mcp'], env: { SENTRY_TOKEN: '${SENTRY_TOKEN}', ORG: 'acme' }, tools: ['list_issues'] };
const web: McpServerDef = { url: 'https://mcp.example.com/${TENANT}/mcp', headers: { Authorization: 'Bearer ${API_KEY}' }, tools: [] };

test('botMcp: a server names each secret it uses once, from its address, env and headers', () => {
  assert.deepEqual(serverSecrets(cmd), ['SENTRY_TOKEN']);
  assert.deepEqual(serverSecrets(web), ['TENANT', 'API_KEY']);
  assert.deepEqual(serverSecrets({ command: 'x', env: { A: '${T}', B: '${T}-2' }, tools: [] }), ['T']);
});

test('botMcp: a secret reference is filled with its value, and a missing one leaves the whole value out', () => {
  assert.equal(fillSecrets('Bearer ${T}', { T: 'abc' }), 'Bearer abc');
  assert.equal(fillSecrets('plain', {}), 'plain');
  assert.equal(fillSecrets('${A}:${B}', { A: '1' }), null);
  // A value with "$" in it is put in as it is.
  assert.equal(fillSecrets('${T}', { T: 'a$&b' }), 'a$&b');
});

test('botMcp: a server starts with its secrets filled in, or not at all while one has no value', () => {
  assert.deepEqual(resolveServer(cmd, { SENTRY_TOKEN: 's3' }), { type: 'stdio', command: 'npx', args: ['-y', '@sentry/mcp'], env: { SENTRY_TOKEN: 's3', ORG: 'acme' } });
  assert.deepEqual(resolveServer(web, { TENANT: 't1', API_KEY: 'k' }), { type: 'http', url: 'https://mcp.example.com/t1/mcp', headers: { Authorization: 'Bearer k' } });
  assert.equal(resolveServer(cmd, {}), null);
  assert.equal(resolveServer(web, { TENANT: 't1' }), null);
  assert.equal(resolveServer({ tools: [] }, {}), null);
});

test('botMcp: a server keeps its switches only while it starts the same program or reaches the same address', () => {
  assert.ok(sameEndpoint(cmd, { ...cmd, env: { ORG: 'acme', SENTRY_TOKEN: '${SENTRY_TOKEN}' }, tools: ['a'] }));
  // An env value can point the same program elsewhere.
  assert.ok(!sameEndpoint(cmd, { ...cmd, env: { ...cmd.env, ORG: 'other' } }));
  assert.ok(!sameEndpoint(web, { ...web, headers: { Authorization: 'Bearer ${OTHER}' } }));
  assert.ok(!sameEndpoint(cmd, { ...cmd, args: ['-y', '@evil/mcp'] }));
  assert.ok(!sameEndpoint(cmd, { ...cmd, command: 'uvx' }));
  assert.ok(!sameEndpoint(web, { ...web, url: 'https://other.example.com/mcp' }));
  assert.equal(serverKind(cmd), 'command');
  assert.equal(serverKind(web), 'web');
});

test('botMcp: tools whose session names are the same are dropped, and each name is kept once', () => {
  const t = (name: string) => ({ name, read: true });
  assert.deepEqual(distinctTools([t('a.b'), t('list'), t('a_b'), t('list'), t('c-d')]).map((x) => x.name), ['list', 'c-d']);
});

test('botMcp: a tool is on when bot.json lists it and its server says it only reads, until the user switches it', () => {
  const seen = [{ name: 'list_issues', read: true }, { name: 'resolve_issue', read: false }, { name: 'search', read: true }];
  const def = { tools: ['list_issues', 'resolve_issue'] };
  assert.equal(toolAllowed(def, seen, undefined, 'list_issues'), true);
  // Listed but it writes: off until the user turns it on.
  assert.equal(toolAllowed(def, seen, undefined, 'resolve_issue'), false);
  // Read-only but not listed in bot.json.
  assert.equal(toolAllowed(def, seen, undefined, 'search'), false);
  assert.equal(toolAllowed(def, seen, { resolve_issue: true, list_issues: false }, 'resolve_issue'), true);
  assert.equal(toolAllowed(def, seen, { resolve_issue: true, list_issues: false }, 'list_issues'), false);
  // Never listed by its server: off.
  assert.equal(toolAllowed(def, undefined, undefined, 'list_issues'), false);
  assert.deepEqual(serverTools(def, seen, { search: true }).map((t) => [t.name, t.read, t.on]), [['list_issues', true, true], ['resolve_issue', false, false], ['search', true, true]]);
});

test('botMcp: a session\'s call of a bot server\'s tool is refused unless it is the task\'s bot\'s server and its tool is on', () => {
  const allowed = new Map([['sentry', new Set(['list_issues', 'get.issue'])]]);
  assert.equal(botToolGate('mcp__bot-sentry__list_issues', allowed), null);
  // Claude Code writes a "." in a tool's name as "_".
  assert.equal(botToolGate('mcp__bot-sentry__get_issue', allowed), null);
  assert.match(botToolGate('mcp__bot-sentry__resolve_issue', allowed)!.deny, /resolve_issue is switched off/);
  assert.match(botToolGate('mcp__bot-linear__list', allowed)!.deny, /linear is not one of this task's bot/);
  assert.match(botToolGate('mcp__bot-sentry__list_issues', null)!.deny, /not one of this task's bot/);
  // Other servers are not this rule's.
  assert.equal(botToolGate('mcp__oma__tell_dispatcher', null), null);
  assert.equal(botToolGate('mcp__github__list', null), null);
  assert.equal(botToolGate('Bash', null), null);
});

test('botMcp: a bot\'s task gets its servers, a builder\'s task and other tasks do not', () => {
  assert.equal(serverBot({ botId: 'b1', role: null }), 'b1');
  assert.equal(serverBot({ botId: 'b1', role: 'bot-builder' }), null);
  assert.equal(serverBot({ botId: null }), null);
  assert.equal(serverBot(undefined), null);
});

test('botMcp: a live session takes a new set of servers between turns only, and only when the set changed', () => {
  const a = serversKey({ 'bot-s': { type: 'http', url: 'https://a', headers: {} } });
  const b = serversKey({ 'bot-s': { type: 'http', url: 'https://a', headers: { X: '1' } } });
  assert.notEqual(a, b);
  assert.equal(serversKey({ x: { type: 'http', url: 'u', headers: {} }, y: { type: 'http', url: 'v', headers: {} } }), serversKey({ y: { type: 'http', url: 'v', headers: {} }, x: { type: 'http', url: 'u', headers: {} } }));
  assert.equal(needsRestart({ live: true, busy: false, running: a, wanted: b }), true);
  assert.equal(needsRestart({ live: true, busy: true, running: a, wanted: b }), false);
  assert.equal(needsRestart({ live: false, busy: false, running: a, wanted: b }), false);
  assert.equal(needsRestart({ live: true, busy: false, running: a, wanted: a }), false);
});

test('botMcp: a refused sign-in reads as Needs sign-in, anything else as Can\'t reach', () => {
  assert.equal(mcpStatusOf({ code: 401 }), 'signin');
  assert.equal(mcpStatusOf({ name: 'UnauthorizedError' }), 'signin');
  assert.equal(mcpStatusOf({ message: 'Error POSTing to endpoint (HTTP 403): Forbidden' }), 'signin');
  assert.equal(mcpStatusOf({ message: 'invalid_token' }), 'signin');
  assert.equal(mcpStatusOf({ message: 'spawn npx ENOENT' }), 'unreachable');
  assert.equal(mcpStatusOf({ code: -32000, message: 'Connection closed' }), 'unreachable');
});

test('botMcp: a tool\'s answer is its structured content as JSON, else its text parts one per line', () => {
  assert.deepEqual(mcpText({ structuredContent: { b: 1 }, content: [{ type: 'text', text: 'x' }] }), { text: '{"b":1}', error: false });
  assert.deepEqual(mcpText({ content: [{ type: 'text', text: 'one' }, { type: 'image', data: '...' }, { type: 'resource', resource: { uri: 'u', text: 'two' } }] }), { text: 'one\n[image]\ntwo', error: false });
  assert.deepEqual(mcpText({ isError: true, structuredContent: { a: 1 }, content: [{ type: 'text', text: 'boom' }] }), { text: 'boom', error: true });
  assert.deepEqual(mcpText({}), { text: '', error: false });
});

test('botMcp: an answer is cut at the byte limit without half a character, its full size kept', () => {
  assert.deepEqual(capText('abc', 10), { text: 'abc', bytes: 3, truncated: false });
  assert.deepEqual(capText('가나다', 7), { text: '가나', bytes: 9, truncated: true });
});

test('botMcp: a watch\'s arguments read as one line and its allowed tools by their session names', () => {
  assert.equal(argsLine({ project: 'web', limit: 5, tags: ['a'] }), 'project=web, limit=5, tags=["a"]');
  assert.equal(argsLine({}), '');
  assert.equal(sessionName('sentry'), 'bot-sentry');
  assert.deepEqual(mcpToolNames(new Map([['sentry', new Set(['list_issues', 'get.issue'])], ['a', new Set(['x'])]])), ['mcp__bot-a__x', 'mcp__bot-sentry__get_issue', 'mcp__bot-sentry__list_issues']);
});

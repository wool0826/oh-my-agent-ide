import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanOllama, compactWindow, ctxOf, holdMs, normalizeOllamaUrl, ollamaEnv, ollamaFault, parsePsCtx, parseShow, parseTags, serverModels, serves, sessionMode, sessionModeAnswer, turnFault, withoutAutoMode } from '../src/shared/ollama';

test('ollama: an address gets a scheme and Ollama\'s port when they are missing', () => {
  assert.equal(normalizeOllamaUrl(''), 'http://localhost:11434');
  assert.equal(normalizeOllamaUrl('localhost'), 'http://localhost:11434');
  assert.equal(normalizeOllamaUrl('192.168.0.5'), 'http://192.168.0.5:11434');
  assert.equal(normalizeOllamaUrl('http://gpu-box:8080/'), 'http://gpu-box:8080');
  assert.equal(normalizeOllamaUrl('http://gpu-box:80'), 'http://gpu-box');
  assert.equal(normalizeOllamaUrl('https://ollama.com'), 'https://ollama.com');
});

test('ollama: an /api or /v1 suffix and trailing slashes are dropped, a path prefix stays', () => {
  assert.equal(normalizeOllamaUrl('http://localhost:11434/api/'), 'http://localhost:11434');
  assert.equal(normalizeOllamaUrl('https://proxy.example/ollama/v1'), 'https://proxy.example/ollama');
});

test('ollama: what is not an http address is refused', () => {
  assert.equal(normalizeOllamaUrl('ftp://host'), null);
  assert.equal(normalizeOllamaUrl('http://user:pw@host'), null);
  assert.equal(normalizeOllamaUrl('http://'), null);
  assert.equal(normalizeOllamaUrl('http://host?x=1'), null);
});

test('ollama: /api/tags gives the model names once each', () => {
  assert.deepEqual(parseTags({ models: [{ name: 'qwen3-coder:30b' }, { model: 'gpt-oss:20b' }, { name: 'qwen3-coder:30b' }, { name: '' }, {}] }), ['qwen3-coder:30b', 'gpt-oss:20b']);
  assert.deepEqual(parseTags(null), []);
  assert.deepEqual(parseTags({ models: 'x' }), []);
});

test('ollama: /api/show says whether the model calls tools and its context', () => {
  assert.deepEqual(parseShow({ capabilities: ['completion', 'tools'], model_info: { 'qwen3moe.context_length': 262144 } }), { tools: true, ctx: 262144 });
  assert.deepEqual(parseShow({ capabilities: ['embedding'], model_info: {} }), { tools: false, ctx: null });
  // A server that reports no capabilities is trusted.
  assert.deepEqual(parseShow({}), { tools: true, ctx: null });
});

test('ollama: /api/ps gives the smallest context loaded now', () => {
  assert.equal(parsePsCtx({ models: [{ context_length: 4096 }, { context_length: 65536 }] }), 4096);
  assert.equal(parsePsCtx({ models: [] }), null);
  assert.equal(parsePsCtx(undefined), null);
});

test('ollama: the environment points Claude Code at the server for every model alias', () => {
  const env = ollamaEnv('http://localhost:11434', '', 'qwen3-coder:30b');
  assert.equal(env.ANTHROPIC_BASE_URL, 'http://localhost:11434');
  assert.equal(env.ANTHROPIC_AUTH_TOKEN, 'ollama');
  assert.equal(env.ANTHROPIC_API_KEY, '');
  for (const k of ['ANTHROPIC_MODEL', 'ANTHROPIC_DEFAULT_OPUS_MODEL', 'ANTHROPIC_DEFAULT_SONNET_MODEL', 'ANTHROPIC_DEFAULT_HAIKU_MODEL', 'ANTHROPIC_SMALL_FAST_MODEL', 'CLAUDE_CODE_SUBAGENT_MODEL']) {
    assert.equal(env[k], 'qwen3-coder:30b', k);
  }
  assert.equal(ollamaEnv('https://ollama.com', 'k-1', 'm:1').ANTHROPIC_AUTH_TOKEN, 'k-1');
  assert.equal('CLAUDE_CODE_OAUTH_TOKEN' in env, false);
});

test('ollama: the compaction window follows a smaller model context, never below 64k', () => {
  assert.equal(compactWindow(250_000, 131_072), 131_072);
  assert.equal(compactWindow(250_000, 1_000_000), 250_000);
  assert.equal(compactWindow(250_000, 8192), 64_000);
  assert.equal(compactWindow(250_000, null), 250_000);
});

test('ollama: a failed request is named from its status or its error', () => {
  assert.equal(ollamaFault(0, 'fetch failed ECONNREFUSED'), 'unreachable');
  assert.equal(ollamaFault(0, 'The operation was aborted due to timeout'), 'unreachable');
  assert.equal(ollamaFault(401), 'key');
  assert.equal(ollamaFault(403), 'key');
  assert.equal(ollamaFault(402), 'credits');
  assert.equal(ollamaFault(404), 'model');
  assert.equal(ollamaFault(429), 'limit');
  assert.equal(ollamaFault(503), 'busy');
  assert.equal(ollamaFault(500), 'other');
});

test('ollama: a turn error is about the server only when it says so', () => {
  assert.equal(turnFault('API Error: Connection error.'), 'unreachable');
  assert.equal(turnFault('API Error: 401 {"type":"error","error":{"type":"authentication_error"}}'), 'key');
  assert.equal(turnFault('API Error: 404 model "qwen3:8b" not found'), 'model');
  assert.equal(turnFault('anything', 503), 'busy');
  assert.equal(turnFault('Tool failed: npm test exited 1'), null);
  assert.equal(turnFault('tests failed: 403 lines changed, see /api/401'), null);
  assert.equal(turnFault('API Error: 402 credits'), 'credits');
});

test('ollama: a 429 holds the account for 30 minutes, an overloaded server for 2', () => {
  assert.equal(holdMs('limit'), 30 * 60_000);
  assert.equal(holdMs('busy'), 2 * 60_000);
});

test('ollama: a server serves its models, a bare name meaning :latest', () => {
  const s = { models: [{ id: 'llama3.1:latest', ctx: 131072 }, { id: 'qwen3-coder:30b', ctx: null }] };
  assert.equal(serves(s, 'llama3.1'), true);
  assert.equal(serves(s, 'qwen3-coder:30b'), true);
  assert.equal(serves(s, 'qwen3-coder:480b'), false);
  assert.equal(serves(null, 'x:1'), false);
  assert.equal(ctxOf(s, 'llama3.1'), 131072);
});

test('ollama: a server read back from the settings file keeps what is valid and drops the rest', () => {
  assert.deepEqual(cleanOllama({ url: 'http://h:11434', models: [{ id: 'a:1', ctx: 4096 }, { id: '' }, null, { id: 'b:2', ctx: 'x' }], version: 3 }),
    { url: 'http://h:11434', models: [{ id: 'a:1', ctx: 4096 }, { id: 'b:2', ctx: null }], version: null, checkedAt: null });
  assert.equal(cleanOllama({ models: [] }), null);
  assert.equal(cleanOllama(undefined), null);
});

test('ollama: Settings lists the models of each server in order, and names the server only when there are several', () => {
  const srv = (models: [string, number | null][]) => ({ url: 'http://h:11434', version: null, checkedAt: null, models: models.map(([id, ctx]) => ({ id, ctx })) });
  const one = [{ label: 'Team A' }, { label: 'GPU box', ollama: srv([['qwen3-coder:30b', 262144], ['llama3.1:latest', null]]) }];
  assert.deepEqual(serverModels(one), [{ id: 'qwen3-coder:30b', ctx: 262144, server: null }, { id: 'llama3.1:latest', ctx: null, server: null }]);
  const two = [...one, { label: 'Cloud', ollama: srv([['qwen3-coder:30b', 131072]]) }];
  assert.deepEqual(serverModels(two).map((m) => `${m.server} ${m.id} ${m.ctx}`), ['GPU box qwen3-coder:30b 262144', 'GPU box llama3.1:latest null', 'Cloud qwen3-coder:30b 131072']);
  assert.deepEqual(serverModels([{ label: 'Team A' }, { label: 'x', ollama: null }]), []);
});

test('ollama: auto mode runs as acceptEdits on an Ollama server, and every other mode as it is (T-0399)', () => {
  assert.equal(sessionMode('auto', true), 'acceptEdits');
  assert.equal(sessionMode('plan', true), 'plan');
  assert.equal(sessionMode('default', true), 'default');
  assert.equal(sessionMode('auto', false), 'auto');
  assert.equal(sessionMode('plan', false), 'plan');
});

test('ollama: a plan approval that switches to auto switches to acceptEdits on an Ollama server', () => {
  const approve = { behavior: 'allow', updatedInput: {}, updatedPermissions: [{ type: 'setMode', mode: 'auto', destination: 'session' }, { type: 'addRules', rules: [], behavior: 'allow', destination: 'session' }] };
  assert.deepEqual(sessionModeAnswer(approve, true).updatedPermissions, [{ type: 'setMode', mode: 'acceptEdits', destination: 'session' }, approve.updatedPermissions[1]]);
  assert.equal(sessionModeAnswer(approve, false), approve);
  const plain = { behavior: 'deny', message: 'no' };
  assert.equal(sessionModeAnswer(plain, true), plain);
});

test('ollama: auto mode is switched off in the settings of an Ollama session only', () => {
  assert.deepEqual(withoutAutoMode({ autoCompactWindow: 100_000 }, true), { autoCompactWindow: 100_000, disableAutoMode: 'disable' });
  assert.deepEqual(withoutAutoMode({ autoCompactWindow: 100_000 }, false), { autoCompactWindow: 100_000 });
  assert.equal(withoutAutoMode('/x.json', true), '/x.json');
});

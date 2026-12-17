import test from 'node:test';
import assert from 'node:assert/strict';
import { accountListText, knownModel, matchAccount, pinAccount, pinWait } from '../src/shared/accountPin';

const list = [
  { id: 'a1', label: 'TEAM-A', provider: 'claude' as const },
  { id: 'b2', label: 'Team B' },
  { id: 'g3', label: 'ChatGPT', provider: 'chatgpt' as const },
];
const now = Date.parse('2026-12-11T10:00:00Z');
const at = (min: number) => new Date(now + min * 60_000).toISOString();

test('accountPin: a name matches a label, then an id, ignoring case and spaces', () => {
  assert.equal(matchAccount(list, 'team-a')?.id, 'a1');
  assert.equal(matchAccount(list, '  TEAM B ')?.id, 'b2');
  assert.equal(matchAccount(list, 'G3')?.id, 'g3');
  assert.equal(matchAccount(list, 'team'), null);
  assert.equal(matchAccount(list, ''), null);
});

test('accountPin: an unknown account or another provider cannot be pinned', () => {
  assert.deepEqual(pinAccount(list, 'TEAM-A', 'claude'), { ok: list[0] });
  assert.deepEqual(pinAccount(list, 'team b', 'claude'), { ok: list[1] });
  assert.deepEqual(pinAccount(list, 'nope', 'claude'), { error: 'unknown' });
  assert.deepEqual(pinAccount(list, 'chatgpt', 'claude'), { error: 'provider', account: list[2] });
  assert.deepEqual(pinAccount(list, 'team-a', 'chatgpt'), { error: 'provider', account: list[0] });
});

test('accountPin: a pinned account says why it cannot take its task now', () => {
  const on = { limitedUntil: null };
  assert.equal(pinWait(on, 'claude-opus-5-5', now), null);
  assert.deepEqual(pinWait({ ...on, paused: true, pausedUntil: null }, null, now), { kind: 'off' });
  assert.deepEqual(pinWait({ ...on, paused: true, pausedUntil: at(30) }, null, now), { kind: 'pause', at: now + 30 * 60_000 });
  assert.deepEqual(pinWait({ limitedUntil: at(90) }, null, now), { kind: 'limit', at: now + 90 * 60_000 });
  // A limit that has passed holds nothing.
  assert.equal(pinWait({ limitedUntil: at(-5) }, null, now), null);
});

test("accountPin: a model's own weekly limit holds only that model on the pinned account", () => {
  const a = { limitedUntil: null, modelLimits: { fable: at(600), opus: at(-1) } };
  assert.deepEqual(pinWait(a, 'claude-fable-5-2', now), { kind: 'limit', at: now + 600 * 60_000 });
  assert.equal(pinWait(a, 'claude-opus-5-5', now), null);
});

test('accountPin: the account list names each account state, usage and Workers, then the model ids', () => {
  const w = (u: number | null) => ({ utilization: u, resetsAt: null });
  const text = accountListText({
    accounts: [
      { id: 'a1', label: 'TEAM-A', provider: 'claude', fiveHour: w(42.4), sevenDay: w(13), limitedUntil: null, paused: false, pausedUntil: null },
      { id: 'b2', label: 'TEAM-B', provider: 'claude', fiveHour: w(null), sevenDay: w(null), limitedUntil: null, paused: true, pausedUntil: at(30) },
      { id: 'g3', label: 'GPT', provider: 'chatgpt', fiveHour: w(100), sevenDay: w(80), limitedUntil: at(90), paused: false, pausedUntil: null },
    ],
    workers: [{ id: 'W-1', status: 'running', accountId: 'a1' }, { id: 'W-2', status: 'archived', accountId: 'a1' }, { id: 'W-3', status: 'idle', accountId: 'a1' }],
    models: [{ id: 'claude-opus-5-5', name: 'Claude Opus 5.5', created: '', provider: 'claude' }, { id: 'gpt-5.5', name: 'GPT-5.5', created: '', provider: 'chatgpt' }],
    defaults: { worker: 'claude-opus-5-5', design: 'claude-fable-5-2' },
    time: (ms) => new Date(ms).toISOString().slice(11, 16),
    now,
  });
  assert.match(text, /- TEAM-A \(claude\): on; usage 5h 42%, 7d 13%; Workers: W-1 \(running\), W-3 \(idle\)\n/);
  assert.match(text, /- TEAM-B \(claude\): off until 10:30; usage 5h \?, 7d \?; Workers: none/);
  assert.match(text, /- GPT \(chatgpt\): at its usage limit until 11:30;/);
  assert.match(text, /- claude-opus-5-5: Opus 5\.5 \(claude\)\n- gpt-5\.5: GPT-5\.5 \(chatgpt\)/);
  assert.match(text, /Defaults: opus = claude-opus-5-5, fable = claude-fable-5-2\./);
});

test('accountPin: a model id must be on the model list once it is read', () => {
  const models = [{ id: 'claude-opus-5-5', name: 'Opus', created: '' }];
  assert.equal(knownModel(models, 'claude-opus-5-5'), true);
  assert.equal(knownModel(models, 'claude-opus-9'), false);
  assert.equal(knownModel([], 'anything'), true);
});

test('accountPin: an Ollama server takes a pinned task only for a model it holds (T-0365)', () => {
  const servers = [{ id: 'o1', label: 'GPU box', provider: 'ollama' as const, ollama: { models: [{ id: 'qwen3-coder:30b', ctx: 262144 }] } }];
  assert.equal('ok' in pinAccount(servers, 'gpu BOX', 'ollama', 'qwen3-coder:30b'), true);
  assert.deepEqual(pinAccount(servers, 'GPU box', 'ollama', 'gpt-oss:20b'), { error: 'model', account: servers[0] });
  assert.deepEqual(pinAccount(servers, 'GPU box', 'claude', 'claude-opus-5-5'), { error: 'provider', account: servers[0] });
});

test('accountPin: the account list shows an Ollama server with its models and last failure instead of usage (T-0365)', () => {
  const w = { utilization: null, resetsAt: null };
  const text = accountListText({
    accounts: [{ id: 'o1', label: 'GPU box', provider: 'ollama', fiveHour: w, sevenDay: w, limitedUntil: null, paused: false, pausedUntil: null, lastError: 'No answer', ollama: { url: 'http://gpu:11434', models: [{ id: 'qwen3-coder:30b', ctx: 262144 }], version: '0.40.0', checkedAt: null } }],
    workers: [],
    models: [{ id: 'qwen3-coder:30b', name: 'qwen3-coder:30b', created: '', provider: 'ollama', ctx: 262144 }],
    defaults: { worker: 'claude-opus-5-5', design: 'claude-fable-5-2' },
    time: (ms) => new Date(ms).toISOString().slice(11, 16),
    now,
  });
  assert.match(text, /- GPU box \(ollama\): on; last check failed: No answer; models: qwen3-coder:30b; permission: ask; Workers: none/);
  assert.match(text, /- qwen3-coder:30b: qwen3-coder:30b \(ollama, context 262k\)/);
});

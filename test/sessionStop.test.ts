import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AgentSession, LIMIT_RE } from '../src/main/agents/session';
import { accounts } from '../src/main/accounts';
import { loadSettings } from '../src/main/settings';

// How a session tells a usage limit from a turn that only mentions one, and what Stop does to input sent after the
// stopped turn. Two accounts, so a limit would move the session to the other one. No Claude Code process is started.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-session-'));
process.env.OMA_DATA_DIR = tmp;
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({
  home: path.join(tmp, 'home'), language: 'en', claudeRules: false, claudeMemory: false, selfReview: false,
  accounts: [{ id: 'a1', label: 'One', kind: 'login', plan: 'team' }, { id: 'a2', label: 'Two', kind: 'login', plan: 'team' }],
}));

/** Every start of a session, with what it was sent. */
let starts: { account: string | null; sent: string[] }[] = [];
AgentSession.prototype.start = function () {
  const run = { account: this.cfg.accountId, sent: [] as string[] };
  starts.push(run);
  Object.assign(this, { input: { push: (m: any) => run.sent.push(m.message.content), close() {} }, q: { close() {}, interrupt: async () => {} } });
  this.ev.onAccount?.(this.cfg.accountId);
};

const feed = (s: unknown, m: Record<string, unknown>) => (s as { handle(m: unknown): void }).handle(m);
const say = (text: string, over: Record<string, unknown> = {}) => ({
  type: 'assistant', parent_tool_use_id: null,
  message: { model: 'claude-opus-5-5', content: [{ type: 'text', text }], usage: { input_tokens: 10, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens: 5 } },
  ...over,
});
const result = (over: Record<string, unknown> = {}) => ({ type: 'result', subtype: 'success', is_error: false, result: '', ...over });
const limit = (id: string, on: boolean) => {
  loadSettings().accounts.find((a) => a.id === id)!.limitedUntil = on ? new Date(Date.now() + 3600_000).toISOString() : null;
};
const tick = () => new Promise((r) => setImmediate(r));

const fableHeld = (id: string) => {
  loadSettings().accounts.find((a) => a.id === id)!.modelLimits = { fable: new Date(Date.now() + 3 * 86400_000).toISOString() };
};
const fableLimit = () => ({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', rateLimitType: 'seven_day_fable', utilization: 1, resetsAt: Math.floor(Date.now() / 1000) + 3 * 86400 } });

function open(model = 'claude-opus-5-5') {
  const ends: { text: string; isError: boolean; queued?: boolean }[] = [];
  const statuses: string[] = [];
  let limited = 0;
  const s = new AgentSession({ label: 'S', model, cwd: tmp, systemAppend: '', accountId: 'a1', resume: 'sid' }, {
    onTurnEnd: (r) => ends.push(r),
    onStatus: (st) => statuses.push(st),
    onLimited: () => { limited += 1; },
  });
  s.start();
  return { s, ends, statuses, limited: () => limited };
}

beforeEach(() => {
  starts = [];
  limit('a1', false);
  limit('a2', false);
  for (const a of loadSettings().accounts) a.modelLimits = null;
});

test('the limit pattern matches what Claude Code says about a limit, and 429 only as a whole number', () => {
  for (const text of ["You've hit your 5-hour limit · resets 3pm", 'Claude AI usage limit reached|1760000000', 'API Error: 429 Too Many Requests']) {
    assert.ok(LIMIT_RE.test(text), text);
  }
  for (const text of ['Listening on port 14290.', 'Moved 4290 rows.']) assert.ok(!LIMIT_RE.test(text), text);
});

test('a failed turn whose assistant only mentions a limit does not hold the account or move the session', () => {
  const { s, ends, limited } = open();
  s.send('Fix the retry loop.');
  feed(s, say('Fixed the retry loop from issue #429 and added a rate limiter test; the usage limit reached check stays.'));
  feed(s, result({ subtype: 'error_during_execution', is_error: true, errors: ['Tool execution failed'] }));
  assert.ok(accounts.isFree('a1'));
  assert.equal(starts.length, 1);
  assert.equal(limited(), 0);
  assert.deepEqual(ends.map((e) => e.isError), [true]);
});

test('a turn the user stopped is never taken for a limit', async () => {
  const { s, ends } = open();
  s.send('Go.');
  feed(s, say('Hit the rate limit of the test server.'));
  await s.interrupt();
  feed(s, result({ is_error: true, result: 'usage limit reached' }));
  assert.ok(accounts.isFree('a1'));
  assert.equal(starts.length, 1);
  assert.equal(ends.length, 1);
});

test('a limit Claude Code reports still moves the session to another account', () => {
  for (const [msg, res] of [
    [say('Claude AI usage limit reached', { error: 'rate_limit' }), result({ is_error: true, result: 'Claude AI usage limit reached' })],
    [say('Working.'), result({ is_error: true, result: 'API Error', api_error_status: 429 })],
  ] as const) {
    starts = [];
    limit('a1', false);
    const { s, ends } = open();
    s.send('Go.');
    feed(s, msg);
    feed(s, res);
    assert.ok(!accounts.isFree('a1'));
    assert.equal(s.accountId, 'a2');
    assert.equal(starts.length, 2);
    assert.match(starts[1].sent[0], /resumed on another account/);
    assert.equal(ends.length, 0);
  }
});

test('a model’s own weekly limit holds that model only: the account stays free and the session moves to another account', () => {
  const { s, ends } = open('claude-fable-5-2');
  s.send('Go.');
  feed(s, fableLimit());
  feed(s, say("You've hit your Fable limit", { error: 'rate_limit' }));
  feed(s, result({ is_error: true, result: "You've hit your Fable limit" }));
  assert.ok(accounts.isFree('a1'));
  assert.ok(accounts.isFree('a1', 'claude-opus-5-5'));
  assert.ok(!accounts.isFree('a1', 'claude-fable-5-2'));
  assert.equal(loadSettings().accounts.find((a) => a.id === 'a1')!.sevenDay?.utilization ?? null, null);
  assert.equal(s.accountId, 'a2');
  assert.match(starts[1].sent[0], /resumed on another account/);
  assert.equal(ends.length, 0);
});

test('a model held by its own weekly limit on every account runs as another model on a free account', () => {
  fableHeld('a2');
  const { s, ends } = open('claude-fable-5-2');
  s.send('Go.');
  feed(s, fableLimit());
  feed(s, say("You've hit your Fable limit", { error: 'rate_limit' }));
  feed(s, result({ is_error: true, result: "You've hit your Fable limit" }));
  assert.ok(accounts.isFree('a1') && accounts.isFree('a2'));
  assert.equal(starts.length, 2);
  assert.equal((s as unknown as { cfg: { model: string } }).cfg.model, loadSettings().workerModel);
  assert.match(starts[1].sent[0], /switched to another model|resumed on another account/);
  assert.equal(ends.length, 0);
});

test('a session made for a model held on every account starts on another model', () => {
  fableHeld('a1');
  fableHeld('a2');
  const { s } = open('claude-fable-5-2');
  assert.ok(s.ready(false));
  assert.equal((s as unknown as { cfg: { model: string } }).cfg.model, loadSettings().workerModel);
});

test('Stop drops input queued behind the stopped turn, so no next turn starts; what was sent after Stop still goes out', async () => {
  const { s, ends, statuses } = open();
  s.send('First.');
  s.send('Second, queued.');
  await s.interrupt();
  s.send('Sent after Stop.');
  feed(s, result({ subtype: 'error_during_execution', is_error: true, errors: [], queued_turn_count: 2 }));
  // The stopped turn ends the work: nothing queued behind it follows.
  assert.deepEqual(ends.map((e) => [e.isError, e.queued]), [[true, false]]);
  assert.equal(statuses.at(-1), 'error');
  await tick();
  // A new process resumes the conversation with only the message sent after Stop.
  assert.equal(starts.length, 2);
  assert.deepEqual(starts[1].sent, ['Sent after Stop.']);
  assert.equal(s.busy, true);
});

test('without Stop, input queued behind a turn still follows it', () => {
  const { s, ends } = open();
  s.send('First.');
  s.send('Second, queued.');
  feed(s, result({ result: 'Done.', queued_turn_count: 1 }));
  assert.deepEqual(ends.map((e) => e.queued), [true]);
  assert.equal(starts.length, 1);
  assert.equal(s.busy, true);
});

test('T-0364: a session tells its owner what a gh call that posted or read PR comments printed, and when it was made, once it went through', () => {
  const seen: { use: { read: boolean; write: boolean; prs: string[] }; output: string; at: string }[] = [];
  const s = new AgentSession({ label: 'S', model: 'claude-opus-5-5', cwd: tmp, systemAppend: '', accountId: 'a1', resume: null }, {
    onPrComments: (use, output, at) => seen.push({ use, output, at }),
  });
  s.start();
  const call = (id: string, command: string) => ({
    type: 'assistant', parent_tool_use_id: null,
    message: { model: 'claude-opus-5-5', content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }], usage: { input_tokens: 10, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens: 5 } },
  });
  const done = (id: string, content: unknown, isError = false) => ({ type: 'user', parent_tool_use_id: null, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content, is_error: isError }] } });
  const before = new Date().toISOString();
  feed(s, call('t1', 'gh pr comment 1 -b "Renamed"'));
  feed(s, call('t2', 'npm test'));
  feed(s, call('t3', 'gh api repos/o/r/pulls/1/comments'));
  feed(s, done('t2', 'ok'));
  feed(s, done('t1', 'https://github.com/o/r/pull/1#issuecomment-55'));
  feed(s, done('t3', [{ type: 'text', text: 'rate limited' }], true));
  assert.equal(seen.length, 1);
  assert.deepEqual([seen[0].use, seen[0].output], [{ read: false, write: true, prs: [] }, 'https://github.com/o/r/pull/1#issuecomment-55']);
  // The time of the call, not of its result: what was written while gh ran is not taken as read.
  assert.ok(seen[0].at >= before && seen[0].at <= new Date().toISOString());
});

test('T-0689: a session tells its owner which file an Artifact call put up and where, once it went through', () => {
  const seen: { url: string; path: string }[] = [];
  const s = new AgentSession({ label: 'S', model: 'claude-opus-5-5', cwd: tmp, systemAppend: '', accountId: 'a1', resume: null }, { onPublished: (p) => seen.push(p) });
  s.start();
  const call = (id: string, input: unknown) => ({
    type: 'assistant', parent_tool_use_id: null,
    message: { model: 'claude-opus-5-5', content: [{ type: 'tool_use', id, name: 'Artifact', input }], usage: { input_tokens: 10, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens: 5 } },
  });
  const done = (id: string, text: string, isError = false) => ({ type: 'user', parent_tool_use_id: null, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: [{ type: 'text', text }], is_error: isError }] } });
  feed(s, call('t1', { file_path: '/o/a.html' }));
  feed(s, call('t2', { action: 'read', url: 'https://claude.ai/artifact/Other1' }));
  feed(s, call('t3', { file_path: '/o/b.html' }));
  feed(s, done('t2', 'https://claude.ai/artifact/Other1'));
  feed(s, done('t3', 'Refused: https://claude.ai/artifact/Bad1', true));
  feed(s, done('t1', 'Published to https://claude.ai/artifact/Good1'));
  assert.deepEqual(seen, [{ url: 'https://claude.ai/artifact/Good1', path: '/o/a.html' }]);
});

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AgentSession, sessionSettings, type CompactEvent } from '../src/main/agents/session';
import { workers } from '../src/main/agents/workers';
import { startTask } from '../src/main/agents/workers/queue';
import { dispatcher } from '../src/main/agents/dispatcher';
import { accounts } from '../src/main/accounts';
import { store } from '../src/main/store';
import { loadSettings, updateSettings } from '../src/main/settings';
import { CLAUDE_COMPACT_RESERVE, COMPACT_AT, COMPACT_MIN_GROWTH, CONTEXT_WINDOW, DISPATCHER_COMPACT_DEFAULT, WORKER_COMPACT_DEFAULT, WORKER_TASK_COMPACT, shouldCompact } from '../src/shared/context';
import { carryFile, readCarry } from '../src/main/agents/workers/carry';
import type { Task, Worker } from '../src/shared/types';
import { DISPATCHER_COMPACT, WORKER_COMPACT, compactCommand } from '../src/shared/compactInstructions';

// Settings and the IDE home live in a temp folder. Two accounts, so a limit can move a session to the other one.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-compact-'));
process.env.OMA_DATA_DIR = tmp;
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({
  home: path.join(tmp, 'home'), language: 'en', claudeRules: false, claudeMemory: false, selfReview: false,
  accounts: [{ id: 'a1', label: 'One', kind: 'login', plan: 'team' }, { id: 'a2', label: 'Two', kind: 'login', plan: 'team' }],
}));

/** Every start of a session, with what it was sent. No Claude Code process is started. */
let starts: { account: string | null; sent: string[] }[] = [];
AgentSession.prototype.start = function (keepTools = false) {
  (this as unknown as { pickSetup(keep: boolean): void }).pickSetup(keepTools);
  const run = { account: this.cfg.accountId, sent: [] as string[] };
  starts.push(run);
  Object.assign(this, { input: { push: (m: any) => run.sent.push(m.message.content), close() {} }, q: { close() {} } });
  this.ev.onAccount?.(this.cfg.accountId);
};
const sent = () => starts[starts.length - 1]?.sent ?? [];

const LIMIT_TEXT = "Error during compaction: You've hit your 5-hour limit · resets 12:10am (Asia/Seoul)";
const feed = (s: unknown, m: Record<string, unknown>) => (s as unknown as { handle(m: unknown): void }).handle(m);
const assistant = (tokens: number, text = 'Working on it.') => ({
  type: 'assistant', parent_tool_use_id: null,
  message: { model: 'claude-opus-5-5', content: [{ type: 'text', text }], usage: { input_tokens: 10, cache_read_input_tokens: tokens - 10, cache_creation_input_tokens: 0, output_tokens: 0 } },
});
/** What Claude Code answers when /compact fails: its own text, then a result that is not an error. */
const compactError = (text: string) => ({
  type: 'assistant', parent_tool_use_id: null,
  message: { model: '<synthetic>', content: [{ type: 'text', text }], usage: { input_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens: 0 } },
});
const result = (over: Record<string, unknown> = {}) => ({ type: 'result', subtype: 'success', is_error: false, result: '', ...over });
const status = (over: Record<string, unknown>) => ({ type: 'system', subtype: 'status', status: null, ...over });
const boundary = (pre: number, post: number, trigger = 'manual') => ({ type: 'system', subtype: 'compact_boundary', compact_metadata: { trigger, pre_tokens: pre, post_tokens: post } });

function open(accountId = 'a1') {
  const events: CompactEvent[] = [];
  const statuses: string[] = [];
  let limited = 0;
  const s = new AgentSession({ label: 'S', model: 'claude-opus-5-5', cwd: tmp, systemAppend: '', accountId, resume: null }, {
    onCompact: (e) => events.push(e),
    onStatus: (st) => statuses.push(st),
    onLimited: () => { limited += 1; },
  });
  s.start();
  return { s, events, statuses, limited: () => limited };
}

const limit = (id: string, on: boolean) => {
  loadSettings().accounts.find((a) => a.id === id)!.limitedUntil = on ? new Date(Date.now() + 3600_000).toISOString() : null;
};
const tick = () => new Promise((r) => setImmediate(r));

beforeEach(() => {
  starts = [];
  limit('a1', false);
  limit('a2', false);
});

test('sessions give Claude Code the app window, so it compacts by itself (mid-turn too) before reaching it', () => {
  assert.equal(CONTEXT_WINDOW, 250_000);
  assert.equal(COMPACT_AT, 200_000);
  assert.deepEqual(sessionSettings(undefined), { autoCompactWindow: CONTEXT_WINDOW });
  assert.deepEqual(sessionSettings({ autoMemoryEnabled: false }), { autoMemoryEnabled: false, autoCompactWindow: CONTEXT_WINDOW });
});

test('a turn ending at 80% of the window compacts the idle session; just below it does not', () => {
  const { s, events, statuses } = open();
  s.send('Task one');
  feed(s, assistant(COMPACT_AT - 1));
  feed(s, result());
  assert.deepEqual(sent(), ['Task one']);
  assert.equal(events.length, 0);

  s.send('Task two');
  feed(s, assistant(COMPACT_AT));
  feed(s, result());
  assert.deepEqual(sent(), ['Task one', 'Task two', '/compact']);
  assert.deepEqual(events, [{ phase: 'start', tokens: COMPACT_AT }]);
  assert.equal(s.busy, true);

  // Claude Code also says it is compacting; that is the same compaction.
  feed(s, status({ status: 'compacting' }));
  feed(s, boundary(COMPACT_AT + 600, 9_000));
  feed(s, result());
  assert.deepEqual(events, [{ phase: 'start', tokens: COMPACT_AT }, { phase: 'done', from: COMPACT_AT + 600, to: 9_000 }]);
  assert.equal(s.contextTokens, 9_000);
  assert.equal(s.busy, false);
  assert.equal(statuses[statuses.length - 1], 'idle');
  assert.equal(sent().length, 3, 'the compaction turn itself never triggers another one');
});

test("Claude Code's own compaction in the middle of a turn shows as started and done", () => {
  const { s, events } = open();
  s.send('Long task');
  feed(s, assistant(216_000));
  feed(s, status({ status: 'compacting' }));
  feed(s, status({ status: 'compacting', compact_output_chars: 1200 }));
  assert.deepEqual(events, [{ phase: 'start', tokens: 216_000 }]);
  feed(s, boundary(217_400, 12_000, 'auto'));
  feed(s, status({ compact_result: 'success' }));
  feed(s, assistant(15_000, 'Done.'));
  feed(s, result({ result: 'Done.' }));
  assert.deepEqual(events, [{ phase: 'start', tokens: 216_000 }, { phase: 'done', from: 217_400, to: 12_000 }]);
  assert.deepEqual(sent(), ['Long task']);
});

test('a /compact a usage limit stops is retried on another account; nothing is in error or paused', async () => {
  const { s, events, statuses, limited } = open('a1');
  feed(s, assistant(120_000));
  feed(s, result());
  s.compact();
  feed(s, compactError(LIMIT_TEXT));
  feed(s, result());
  await tick();
  assert.deepEqual(events.slice(0, 2), [{ phase: 'start', tokens: 120_000 }, { phase: 'failed', error: LIMIT_TEXT, limited: true }]);
  assert.ok(!accounts.isFree('a1'), 'the account the limit rejected is held');
  assert.equal(s.accountId, 'a2');
  assert.equal(starts.length, 2);
  assert.deepEqual(sent(), ['/compact'], 'the resumed session compacts; it is not told to continue a task');
  assert.deepEqual(events[2], { phase: 'start', tokens: 120_000 });
  assert.ok(!statuses.includes('error'));
  assert.equal(limited(), 0);

  feed(s, boundary(120_500, 8_000));
  feed(s, result());
  assert.deepEqual(events[3], { phase: 'done', from: 120_500, to: 8_000 });
  assert.equal(statuses[statuses.length - 1], 'idle');
});

test('with every other account at its limit, a failed compaction leaves the session idle and pauses nothing', async () => {
  limit('a2', true);
  const { s, events, statuses, limited } = open('a1');
  feed(s, assistant(90_000));
  s.compact();
  feed(s, status({ compact_result: 'failed', compact_error: "You've hit your 5-hour limit" }));
  feed(s, result({ is_error: true, result: "You've hit your 5-hour limit" }));
  await tick();
  assert.equal(events.filter((e) => e.phase === 'failed').length, 1);
  assert.equal(starts.length, 1);
  assert.equal(s.busy, false);
  assert.equal(statuses[statuses.length - 1], 'idle');
  assert.equal(limited(), 0, 'a compaction cut nothing off, so no task or Dispatcher turn is paused');
});

test('a compaction that fails for another reason is reported, without failover or an error status', () => {
  const { s, events, statuses } = open('a1');
  feed(s, assistant(50_000));
  feed(s, result());
  s.compact();
  feed(s, compactError('Error: No messages to compact'));
  feed(s, result());
  assert.deepEqual(events[1], { phase: 'failed', error: 'Error: No messages to compact', limited: false });
  assert.ok(accounts.isFree('a1'));
  assert.equal(starts.length, 1);
  assert.equal(statuses[statuses.length - 1], 'idle');
});

// --- Owners: what the Worker view and the Dispatcher chat show

const now = new Date().toISOString();

function worker(): { w: Worker; x: Task } {
  const w: Worker = {
    id: 'W-1', title: 'Worker', model: 'claude-opus-5-5', accountId: 'a1', sessionId: 'sid', cwd: tmp, repo: null,
    status: 'running', statusText: '', contextTokens: 0, taskIds: [], createdAt: now, lastActiveAt: now, knowledge: '',
  };
  const x: Task = {
    id: 'T-1', title: 'Task', prompt: 'Do it.', kind: 'other', repo: null, workerId: w.id, status: 'running',
    branch: null, prUrl: null, prState: null, summary: null, files: [], createdAt: now, updatedAt: now, startedAt: now,
    finishedAt: null, reviewSyncedAt: null, seenCommentIds: [],
  };
  w.taskIds.push(x.id);
  Object.assign(store.data, { workers: [w], tasks: [x], chat: [], pendingUpdates: [] });
  return { w, x };
}

test("a Worker's compaction is shown in its conversation, and a limit that stops it does not fail the task", async () => {
  workers.closeAll();
  const { w, x } = worker();
  const s = workers.ensureSession(w)!;
  s.send('Task');
  feed(s, assistant(216_000));
  feed(s, status({ status: 'compacting' }));
  assert.equal(w.statusText, 'Compacting the conversation…');
  feed(s, status({ compact_result: 'failed', compact_error: "You've hit your 5-hour limit" }));
  assert.equal(w.statusText, '');
  assert.equal(x.status, 'running');
  assert.notEqual(w.status, 'error');
  const log = (await store.readLog(w.id)).items.filter((i) => i.from === 'event').map((i) => i.text);
  assert.deepEqual(log, [
    'Compacting the conversation (216K)…',
    "Could not compact the conversation (You've hit your 5-hour limit). The work goes on; it is compacted again later.",
  ]);
  workers.closeAll();
});

test('a Worker is not compacted when its task finishes, only before its next task', async () => {
  workers.closeAll();
  const { w, x } = worker();
  const s = workers.ensureSession(w)!;
  s.send('Task');
  // The turn ends with the task still open: it waits for the Dispatcher.
  feed(s, assistant(WORKER_TASK_COMPACT + 5_000, 'BLOCKED: I need the bucket name.'));
  feed(s, result({ result: 'BLOCKED: I need the bucket name.' }));
  assert.equal(x.status, 'waiting');
  s.send('[Dispatcher] It is stage-eu.');
  feed(s, assistant(WORKER_TASK_COMPACT + 26_000, 'RESULT: Done'));
  feed(s, result({ result: 'RESULT: Done' }));
  assert.equal(x.status, 'done');
  // Finished above the threshold: nothing is compacted, so a question about the task still has all of it.
  s.send('[Dispatcher question] Which file?');
  feed(s, assistant(WORKER_TASK_COMPACT + 27_000, 'src/parse.ts'));
  feed(s, result({ result: 'src/parse.ts' }));
  assert.deepEqual(sent(), ['Task', '[Dispatcher] It is stage-eu.', '[Dispatcher question] Which file?']);

  // A new task: compacted first, and the task message waits for that.
  const next: Task = { ...x, id: 'T-2', title: 'Next', prompt: 'Do the next thing.', status: 'running', startedAt: undefined };
  store.data.tasks.push(next);
  w.taskIds.push(next.id);
  startTask(workers, w, s, next);
  await tick();
  assert.deepEqual(sent().slice(3), [compactCommand(WORKER_COMPACT)]);
  feed(s, boundary(WORKER_TASK_COMPACT + 27_000, 30_000));
  feed(s, result());
  assert.equal(sent().length, 5);
  assert.match(sent()[4], /^\[Task T-2\] Next/);
  workers.closeAll();
});

/** Runs the session's hook for `event` as Claude Code would, and returns what it answered. */
async function hook(s: AgentSession, event: 'PreCompact' | 'SessionStart', input: Record<string, unknown>) {
  const m = s.cfg.hooks?.[event]?.[0];
  assert.ok(m, `no ${event} hook`);
  return m.hooks[0]({ hook_event_name: event, session_id: 'sid', transcript_path: '', cwd: tmp, ...input } as never, undefined, { signal: new AbortController().signal }) as Promise<Record<string, any>>;
}

/** The window a session's Claude Code is started with. */
const windowOf = (s: AgentSession) => (s.options().settings as { autoCompactWindow?: number }).autoCompactWindow;

test('T-0392: a Worker is never compacted between turns of its task; Claude Code compacts it in one past 175K', () => {
  workers.closeAll();
  const { w, x } = worker();
  const s = workers.ensureSession(w) as AgentSession;
  assert.equal(WORKER_TASK_COMPACT, 100_000);
  assert.equal(windowOf(s), 175_000 + CLAUDE_COMPACT_RESERVE);
  s.send('Task');
  // The turn ends to wait for a background run, far past 80% of the old window: the task is still open.
  feed(s, assistant(COMPACT_AT + 40_000, 'Waiting for the e2e run in the background.'));
  feed(s, { type: 'system', subtype: 'background_tasks_changed', tasks: [{ id: 'b1', type: 'local_bash', status: 'running' }] });
  feed(s, result({ result: 'Waiting for the e2e run in the background.' }));
  assert.equal(x.status, 'running');
  assert.deepEqual(sent(), ['Task']);
  workers.closeAll();
});

/** Runs `fn` with a Worker's session, and puts the picked size back. */
async function withPicked(fn: (s: AgentSession, w: Worker, pick: (n: number) => void, turn: (tokens?: number) => Promise<void>) => Promise<void> | void) {
  workers.closeAll();
  const { w } = worker();
  const s = workers.ensureSession(w) as AgentSession;
  // Each turn ends with a report, or the app itself would send the Worker a reminder.
  const turn = async (tokens = 30_000) => { feed(s, assistant(tokens, 'RESULT: done')); feed(s, result({ result: 'RESULT: done' })); await tick(); };
  try { await fn(s, w, (n) => updateSettings({ workerCompactAt: n }), turn); } finally {
    updateSettings({ workerCompactAt: WORKER_COMPACT_DEFAULT });
    workers.closeAll();
  }
}

test('T-0727: a new session is given the picked size plus the reserve, whatever the size', () => withPicked((s, _w, pick) => {
  for (const [size, window] of [[150_000, 183_000], [256_000, 289_000], [967_000, 1_000_000]]) {
    pick(size);
    assert.equal(windowOf(s), window);
  }
}));

test('T-0727: an open Worker takes a new size with the next message between turns, never in one', () => withPicked(async (s, _w, pick, turn) => {
  s.send('[Task T-1] Code');
  pick(256_000);
  s.send('[Dispatcher] A word in the middle of the turn');
  assert.equal(starts.length, 1, 'the turn goes on in its process');
  await turn();
  assert.equal(starts.length, 1, 'nothing restarts before there is a message');
  s.send('[Dispatcher] Go on');
  assert.equal(starts.length, 2);
  assert.deepEqual(sent(), ['[Dispatcher] Go on']);
  await turn();
  s.send('[Dispatcher] And on');
  assert.equal(starts.length, 2, 'once per change');
}));

test('T-0727: a new size waits for background work, which belongs to the process', () => withPicked(async (s, _w, pick, turn) => {
  s.send('[Task T-1] Code');
  await turn();
  (s as unknown as { shells: number }).shells = 1;
  pick(256_000);
  s.send('[Dispatcher] Go on');
  assert.equal(starts.length, 1);
  await turn();
  (s as unknown as { shells: number }).shells = 0;
  s.send('[Dispatcher] Now');
  assert.equal(starts.length, 2);
}));

test('T-0727: a size picked before the compaction for a new task is there when the task goes out', () => withPicked(async (s, _w, pick, turn) => {
  s.send('[Task T-1] Code');
  feed(s, { type: 'system', subtype: 'init', session_id: 'sid' });
  await turn(150_000);
  pick(256_000);
  assert.equal(s.compactFirst(WORKER_TASK_COMPACT), true);
  s.send('[Task T-2] Next');
  feed(s, boundary(150_000, 20_000));
  feed(s, result());
  await tick();
  assert.equal(starts.length, 2);
  assert.deepEqual(sent(), ['[Task T-2] Next']);
}));

test('T-0727: a restart for a new size keeps the Artifact tools of a large context', async () => {
  let want = true, window = 208_000;
  const s = new AgentSession({ label: 'S', model: 'claude-opus-5-5', cwd: tmp, systemAppend: '', accountId: 'a1', resume: 'sid', connectors: true, artifacts: () => want, contextWindow: () => window }, {});
  s.send('[Task T-1] Publish');
  feed(s, assistant(90_000));
  feed(s, result());
  await tick();
  want = false;
  window = 289_000;
  s.send('[Task T-2] Code');
  assert.equal(starts.length, 2);
  assert.equal(windowOf(s), 289_000);
  assert.equal(!!s.options().env?.CLAUDE_CODE_ARTIFACT, true);
  s.close();
});

test("T-0727: a Claude model's own smaller window is kept on the Worker, asked once per process", () => withPicked(async (s, w, pick, turn) => {
  let asked = 0;
  const init = () => {
    (s as unknown as { q: Record<string, unknown> }).q.getContextUsage = async () => { asked += 1; return { rawMaxTokens: Math.min(200_000, windowOf(s)!) }; };
    feed(s, { type: 'system', subtype: 'init', session_id: 'sid' });
  };
  s.send('[Task T-1] Code');
  init();
  await turn();
  init();
  await tick();
  assert.deepEqual([w.modelWindow, asked], [200_000, 1]);
  // A smaller window says nothing new of the model.
  pick(150_000);
  await turn();
  s.send('[Dispatcher] Go on');
  init();
  await tick();
  assert.deepEqual([w.modelWindow, w.window, asked], [200_000, 183_000, 2]);
}));

test('T-0727: a turn Claude Code started by itself is not cut for a new size before its first words', () => withPicked(async (s, w, pick, turn) => {
  s.send('[Task T-1] Code');
  await turn();
  pick(256_000);
  // The last background run ended and its turn has begun: nothing said yet, so the session is not busy.
  feed(s, { type: 'system', subtype: 'init', session_id: 'sid' });
  assert.equal(s.busy, false);
  s.send('[Dispatcher] Go on');
  assert.equal(starts.length, 1);
  assert.equal(w.window, 208_000);
  await turn();
  s.send('[Dispatcher] And on');
  assert.equal(starts.length, 2);
  assert.equal(w.window, 289_000);
}));

test("T-0337: before any compaction in a task the task's record is written, and after it the record goes back into the conversation", async () => {
  workers.closeAll();
  const { w, x } = worker();
  x.steps = [{ title: 'Find the cause', doneAt: now }, { title: 'Fix it', doneAt: null }];
  x.branch = 'agent/t-1';
  const s = workers.ensureSession(w) as AgentSession;
  s.send('Task');
  fs.rmSync(carryFile(w.id), { force: true });
  assert.deepEqual(await hook(s, 'PreCompact', { trigger: 'auto', custom_instructions: null }), {});
  const c = readCarry(w.id)!;
  assert.deepEqual([c.taskId, c.branch, c.steps.map((st) => st.doneAt !== null)], ['T-1', 'agent/t-1', [true, false]]);
  // The summary is written; the session starts again from it and the record is given back, steps and all.
  const out = await hook(s, 'SessionStart', { source: 'compact' });
  assert.equal(out.hookSpecificOutput.hookEventName, 'SessionStart');
  assert.match(out.hookSpecificOutput.additionalContext, /^\[Task record\] Your conversation was compacted while you were on T-1\./);
  assert.match(out.hookSpecificOutput.additionalContext, /1\. \[done\] Find the cause\n {2}2\. \[now\] Fix it/);
  assert.deepEqual(await hook(s, 'SessionStart', { source: 'resume' }), {});
  const log = (await store.readLog(w.id)).items.filter((i) => i.from === 'event').map((i) => i.text);
  assert.ok(log.includes('Task record given back (T-1, steps 1/2).'), log.join(' | '));
  workers.closeAll();
});

test("T-0337: a task's lost steps come back from its record after a compaction", async () => {
  workers.closeAll();
  const { w, x } = worker();
  x.steps = [{ title: 'Find the cause', doneAt: now }, { title: 'Fix it', doneAt: null }];
  const s = workers.ensureSession(w) as AgentSession;
  s.send('Task');
  // Claude Code's own compaction starts: the record is written from its status message too (Codex has no hooks).
  fs.rmSync(carryFile(w.id), { force: true });
  feed(s, assistant(480_000));
  feed(s, status({ status: 'compacting' }));
  assert.equal(readCarry(w.id)?.steps.length, 2);
  x.steps = null;
  await hook(s, 'SessionStart', { source: 'compact' });
  assert.deepEqual(x.steps!.map((st) => st.title), ['Find the cause', 'Fix it']);
  workers.closeAll();
});

test('T-0337: a compaction with no open task writes no record and gives none back', async () => {
  workers.closeAll();
  const { w, x } = worker();
  const s = workers.ensureSession(w) as AgentSession;
  s.send('Task');
  x.status = 'done';
  fs.rmSync(carryFile(w.id), { force: true });
  assert.deepEqual(await hook(s, 'PreCompact', { trigger: 'auto', custom_instructions: null }), {});
  assert.deepEqual(await hook(s, 'SessionStart', { source: 'compact' }), {});
  assert.equal(readCarry(w.id), null);
  workers.closeAll();
});

test('T-0337: the compaction before a new task writes no record and gives none back: the task message follows it', async () => {
  workers.closeAll();
  const { w, x } = worker();
  x.status = 'done';
  const s = workers.ensureSession(w) as AgentSession;
  s.send('Task');
  feed(s, assistant(WORKER_TASK_COMPACT + 30_000, 'RESULT: Done'));
  feed(s, result({ result: 'RESULT: Done' }));
  const next: Task = { ...x, id: 'T-2', title: 'Next', status: 'running', startedAt: undefined, steps: null };
  store.data.tasks.push(next);
  w.taskIds.push(next.id);
  fs.rmSync(carryFile(w.id), { force: true });
  startTask(workers, w, s, next);
  assert.equal(s.compactingForTask, true);
  assert.deepEqual(await hook(s, 'PreCompact', { trigger: 'manual', custom_instructions: null }), {});
  assert.deepEqual(await hook(s, 'SessionStart', { source: 'compact' }), {});
  assert.equal(readCarry(w.id), null);
  workers.closeAll();
});

test('a new task under the threshold, or hardly grown since the last compaction, starts without one', async () => {
  workers.closeAll();
  const { w, x } = worker();
  let s = workers.ensureSession(w) as AgentSession;
  const start = async (id: string) => {
    const t: Task = { ...x, id, title: id, status: 'running', startedAt: undefined };
    store.data.tasks.push(t);
    startTask(workers, w, s, t);
    await tick();
  };
  s.contextTokens = WORKER_TASK_COMPACT - 1;
  await start('T-2');
  assert.deepEqual(sent().map((m) => m.slice(0, 10)), ['[Task T-2]']);
  feed(s, result({ result: 'RESULT: Done' }));
  // A session reopened since (it read no size yet) goes by the size the Worker last showed.
  workers.closeAll();
  s = workers.ensureSession(w) as AgentSession;
  w.contextTokens = WORKER_TASK_COMPACT + COMPACT_MIN_GROWTH;
  await start('T-3');
  assert.deepEqual(sent(), [compactCommand(WORKER_COMPACT)]);
  assert.equal(s.contextTokens, WORKER_TASK_COMPACT + COMPACT_MIN_GROWTH);
  assert.equal(shouldCompact(WORKER_TASK_COMPACT + COMPACT_MIN_GROWTH - 1, WORKER_TASK_COMPACT, WORKER_TASK_COMPACT), false);
  assert.equal(shouldCompact(WORKER_TASK_COMPACT + COMPACT_MIN_GROWTH, WORKER_TASK_COMPACT, WORKER_TASK_COMPACT), true);
  workers.closeAll();
});

test('a Stop during the compaction before a task stops only the compaction: the task still goes out', async () => {
  const s = new AgentSession({ label: 'S', model: 'claude-opus-5-5', cwd: tmp, systemAppend: '', accountId: 'a1', resume: 'sid' }, {});
  assert.equal(s.compactFirst(WORKER_TASK_COMPACT, WORKER_TASK_COMPACT + 30_000), true);
  s.send('[Task T-2] Next');
  await s.interrupt();
  feed(s, result({ subtype: 'error_during_execution', is_error: true, errors: ['Interrupted'] }));
  await tick();
  assert.deepEqual(sent(), [compactCommand(undefined), '[Task T-2] Next']);
  assert.equal(s.busy, true);
  s.close();
});

test('T-0531: the Artifact tools follow the task: on as soon as one wants them, off only after the compaction before a task', async () => {
  let want: boolean | null = false;
  const s = new AgentSession({ label: 'S', model: 'claude-opus-5-5', cwd: tmp, systemAppend: '', accountId: 'a1', resume: 'sid', connectors: true, artifacts: () => want }, {});
  const on = () => !!s.options().env?.CLAUDE_CODE_ARTIFACT;
  const turn = async (tokens: number) => { feed(s, assistant(tokens)); feed(s, result()); await tick(); };
  s.send('[Task T-1] Code');
  assert.equal(on(), false);
  // The claude.ai connectors stay on without the Artifact tools.
  assert.deepEqual(s.options().settings && { ...(s.options().settings as object), autoCompactWindow: 0 }, { enableArtifact: false, autoCompactWindow: 0 });
  await turn(30_000);
  want = true;
  s.send('[Task T-2] Publish a report as an artifact');
  assert.equal(starts.length, 2, 'a task that wants them restarts the process with them');
  assert.equal(on(), true);
  await turn(150_000);
  want = false;
  s.send('[Task T-3] Code');
  assert.equal(starts.length, 2, 'not dropped from a large cached context');
  await turn(150_000);
  // The compaction runs on the process with the tools it has; the task after it goes out on one without them.
  assert.equal(s.compactFirst(WORKER_TASK_COMPACT, 150_000), true);
  s.send('[Task T-4] Code');
  feed(s, boundary(150_000, 20_000));
  feed(s, result());
  await tick();
  assert.equal(starts.length, 3);
  assert.deepEqual(sent(), ['[Task T-4] Code']);
  assert.equal(on(), false);
  assert.equal(s.busy, true);
  // No task to go by (null): the process keeps what it has.
  await turn(25_000);
  want = null;
  s.send('A question');
  assert.equal(starts.length, 3);
  s.close();
});

test('T-0531: a session that does not choose by task (the Dispatcher) keeps the Artifact tools with the connectors, compacting too', () => {
  const s = new AgentSession({ label: 'S', model: 'claude-opus-5-5', cwd: tmp, systemAppend: '', accountId: 'a1', resume: 'sid', connectors: true }, {});
  s.compact();
  assert.equal(!!s.options().env?.CLAUDE_CODE_ARTIFACT, true);
  assert.equal((s.options().settings as { enableArtifact?: boolean }).enableArtifact, true);
  s.close();
});

test('T-0531: the Artifact tools are not switched while background work runs', async () => {
  let want = false;
  const s = new AgentSession({ label: 'S', model: 'claude-opus-5-5', cwd: tmp, systemAppend: '', accountId: 'a1', resume: 'sid', connectors: true, artifacts: () => want }, {});
  s.send('[Task T-1] Code');
  feed(s, assistant(30_000));
  feed(s, result());
  await tick();
  (s as unknown as { shells: number }).shells = 1;
  want = true;
  s.send('[Dispatcher] Also publish it as an artifact');
  assert.equal(starts.length, 1);
  s.close();
});

test('T-0531: a process started only to compact keeps the last Artifact setting', async () => {
  let want = true;
  const s = new AgentSession({ label: 'S', model: 'claude-opus-5-5', cwd: tmp, systemAppend: '', accountId: 'a1', resume: 'sid', connectors: true, artifacts: () => want }, {});
  s.send('[Task T-1] Publish');
  feed(s, assistant(150_000));
  feed(s, result());
  await tick();
  // The process went away between tasks (a stop with background work, a dead process).
  (s as unknown as { q: unknown }).q = null;
  want = false;
  assert.equal(s.compactFirst(WORKER_TASK_COMPACT, 150_000), true);
  assert.equal(!!s.options().env?.CLAUDE_CODE_ARTIFACT, true);
  s.close();
});

/** The notice a resumed session hears first: a shell the last session left did not finish (T-0386 F1). */
const NOTICE = 'The background command did not finish before the last session ended; nothing to do.';

test('T-0392: a turn the model answers while a /compact waits is not the compaction; the compaction after it is', () => {
  const events: CompactEvent[] = [];
  const turns: { internal: boolean; queued?: boolean }[] = [];
  const s = new AgentSession({ label: 'S', model: 'claude-opus-5-5', cwd: tmp, systemAppend: '', accountId: 'a1', resume: 'sid' }, {
    onCompact: (e) => events.push(e),
    onTurnEnd: (r) => turns.push({ internal: r.internal, queued: r.queued }),
  });
  assert.equal(s.compactFirst(WORKER_TASK_COMPACT, WORKER_TASK_COMPACT + 30_000), true);
  s.send('[Task T-2] Next');
  // Claude Code first answers the notice the last session left, in a turn of its own.
  feed(s, assistant(WORKER_TASK_COMPACT + 31_000, NOTICE));
  feed(s, result({ result: NOTICE }));
  assert.deepEqual(events.map((e) => e.phase), ['start']);
  assert.equal(s.compactingForTask, true);
  assert.equal(s.busy, true);
  assert.deepEqual(turns, [{ internal: false, queued: true }]);
  assert.deepEqual(sent(), [compactCommand(undefined)]);
  // Then the /compact runs and works: the task goes out after it.
  feed(s, status({ status: 'compacting' }));
  feed(s, boundary(WORKER_TASK_COMPACT + 31_000, 12_000));
  feed(s, status({ compact_result: 'success' }));
  feed(s, result());
  assert.deepEqual(events.map((e) => e.phase), ['start', 'done']);
  assert.equal(s.compactingForTask, false);
  assert.deepEqual(sent(), [compactCommand(undefined), '[Task T-2] Next']);
  s.close();
});

test("T-0392: a /compact that fails still fails after the model's own turn; one a Stop drops lets the task out", async () => {
  const events: CompactEvent[] = [];
  const s = new AgentSession({ label: 'S', model: 'claude-opus-5-5', cwd: tmp, systemAppend: '', accountId: 'a1', resume: 'sid' }, {
    onCompact: (e) => events.push(e),
  });
  assert.equal(s.compactFirst(WORKER_TASK_COMPACT, WORKER_TASK_COMPACT + 30_000), true);
  s.send('[Task T-2] Next');
  feed(s, assistant(WORKER_TASK_COMPACT + 31_000, NOTICE));
  feed(s, result({ result: NOTICE }));
  feed(s, compactError('Error during compaction: Error: No messages to compact'));
  feed(s, result());
  assert.deepEqual(events.map((e) => e.phase), ['start', 'failed']);
  assert.deepEqual(sent(), [compactCommand(undefined), '[Task T-2] Next']);
  s.close();

  // A Stop during the notice drops the /compact queued behind it: the task it held still goes out.
  starts = [];
  events.length = 0;
  const s2 = new AgentSession({ label: 'S', model: 'claude-opus-5-5', cwd: tmp, systemAppend: '', accountId: 'a1', resume: 'sid' }, {
    onCompact: (e) => events.push(e),
  });
  assert.equal(s2.compactFirst(WORKER_TASK_COMPACT, WORKER_TASK_COMPACT + 30_000), true);
  s2.send('[Task T-2] Next');
  feed(s2, assistant(WORKER_TASK_COMPACT + 31_000, NOTICE));
  await s2.interrupt();
  feed(s2, result({ subtype: 'error_during_execution', is_error: true, errors: ['Interrupted'] }));
  await tick();
  assert.deepEqual(events.map((e) => e.phase), ['start', 'failed']);
  assert.equal(s2.compactingForTask, false);
  assert.deepEqual(sent(), ['[Task T-2] Next']);
  s2.close();
});

test("T-0392: Claude Code's own compaction in the model's turn, or a limit there, leaves the waiting /compact to come", async () => {
  const events: CompactEvent[] = [];
  const s = new AgentSession({ label: 'S', model: 'claude-opus-5-5', cwd: tmp, systemAppend: '', accountId: 'a1', resume: 'sid' }, {
    onCompact: (e) => events.push(e),
  });
  assert.equal(s.compactFirst(WORKER_TASK_COMPACT, WORKER_TASK_COMPACT + 30_000), true);
  s.send('[Task T-2] Next');
  // The model's turn passes the window: Claude Code compacts it by itself, then the turn ends.
  feed(s, assistant(WORKER_TASK_COMPACT + 31_000, NOTICE));
  feed(s, boundary(WORKER_TASK_COMPACT + 31_000, 20_000, 'auto'));
  feed(s, status({ compact_result: 'success' }));
  feed(s, assistant(21_000, 'Nothing to do.'));
  feed(s, result({ result: 'Nothing to do.' }));
  assert.equal(s.compactingForTask, true);
  assert.deepEqual(sent(), [compactCommand(undefined)]);

  // The next model turn is cut off by a limit: the /compact queued behind it goes to the other account first.
  feed(s, assistant(22_000, 'Still nothing.'));
  feed(s, { type: 'assistant', parent_tool_use_id: null, error: 'rate_limit', message: { model: '<synthetic>', content: [{ type: 'text', text: "You've hit your 5-hour limit" }] } });
  feed(s, result({ is_error: true, result: "You've hit your 5-hour limit" }));
  await tick();
  assert.equal(starts.length, 2);
  assert.deepEqual(sent(), [compactCommand(undefined)]);
  feed(s, boundary(22_000, 15_000));
  feed(s, result());
  assert.deepEqual(sent(), [compactCommand(undefined), '[Task T-2] Next']);
  assert.ok(!events.some((e) => e.phase === 'failed'));
  s.close();
});

test("T-0392: after a resumed Worker's notice turn, the compaction before its new task gives back no record of it", async () => {
  workers.closeAll();
  const { w, x } = worker();
  x.status = 'done';
  const s = workers.ensureSession(w) as AgentSession;
  s.contextTokens = WORKER_TASK_COMPACT + 30_000;
  const next: Task = { ...x, id: 'T-2', title: 'Next', status: 'running', startedAt: undefined, steps: null };
  store.data.tasks.push(next);
  w.taskIds.push(next.id);
  const events = async () => (await store.readLog(w.id)).items.filter((i) => i.from === 'event').map((i) => i.text);
  const before = (await events()).length;
  startTask(workers, w, s, next);
  feed(s, assistant(WORKER_TASK_COMPACT + 31_000, NOTICE));
  feed(s, result({ result: NOTICE }));
  assert.equal(s.compactingForTask, true);
  assert.equal(next.status, 'running');
  assert.deepEqual(await hook(s, 'SessionStart', { source: 'compact' }), {});
  const log = (await events()).slice(before);
  assert.ok(!log.some((l) => /Could not compact|given back/.test(l)), log.join(' | '));
  workers.closeAll();
});

test('a task message that waited for a compaction a limit stopped goes on another account, or back to the owner', () => {
  const held: string[][] = [];
  const s = new AgentSession({ label: 'S', model: 'claude-opus-5-5', cwd: tmp, systemAppend: '', accountId: 'a1', resume: 'sid' }, {
    onLimited: (h) => { held.push(h ?? []); },
  });
  assert.equal(s.compactFirst(WORKER_TASK_COMPACT, WORKER_TASK_COMPACT + 30_000), true);
  s.send('[Task T-2] Next');
  assert.deepEqual(sent(), [compactCommand(undefined)]);
  // The other account takes over and compacts; then the task goes out there.
  feed(s, compactError(LIMIT_TEXT));
  feed(s, result());
  assert.equal(starts.length, 2);
  assert.deepEqual(sent(), [compactCommand(undefined)]);
  feed(s, boundary(WORKER_TASK_COMPACT + 30_000, 20_000));
  feed(s, result());
  assert.deepEqual(sent(), [compactCommand(undefined), '[Task T-2] Next']);

  // Every account limited: the message goes back to the owner instead of being lost.
  feed(s, assistant(21_000));
  feed(s, assistant(WORKER_TASK_COMPACT + 45_000, 'Done'));
  feed(s, result({ result: 'Done' }));
  assert.equal(s.compactFirst(WORKER_TASK_COMPACT), true);
  s.send('[Task T-3] Later');
  limit('a1', true);
  feed(s, compactError(LIMIT_TEXT));
  feed(s, result());
  assert.deepEqual(held, [['[Task T-3] Later']]);
  s.close();
});

test('T-0392: a Worker runs with a 1-hour prompt cache and without the bundled skills; the Dispatcher keeps its own', () => {
  workers.closeAll();
  const { w } = worker();
  // With all processors nothing is said of them (T-0961).
  updateSettings({ cpuCores: os.cpus().length });
  assert.deepEqual((workers.ensureSession(w) as AgentSession).cfg.env, { CLAUDE_CODE_PROMPT_CACHE_TTL: '1h', CLAUDE_CODE_DISABLE_BUNDLED_SKILLS: '1', GH_HOST: process.env.GH_HOST });
  assert.equal((dispatcher as unknown as { open(): AgentSession }).open().cfg.env, undefined);
  workers.closeAll();
});

test('T-0961: a Worker keeps to the processors of the setting, read as its process starts; the Dispatcher does not', { skip: os.cpus().length < 3 }, () => {
  workers.closeAll();
  const { w } = worker();
  const { cfg } = workers.ensureSession(w) as AgentSession;
  const before = process.env.CARGO_BUILD_JOBS;
  delete process.env.CARGO_BUILD_JOBS;
  try {
    for (const n of [2, 1]) { updateSettings({ cpuCores: n }); assert.ok(Number(cfg.env!.CARGO_BUILD_JOBS) <= n, `${n}`); }
  } finally { if (before !== undefined) process.env.CARGO_BUILD_JOBS = before; }
  assert.equal(cfg.limited, true);
  const own = (dispatcher as unknown as { open(): AgentSession }).open().cfg;
  assert.deepEqual([own.limited, own.env], [undefined, undefined]);
  workers.closeAll();
});

test('the Dispatcher chat says when its conversation was compacted, and why it could not be', () => {
  worker();
  const s = (dispatcher as unknown as { open(): AgentSession }).open();
  s.ev.onCompact!({ phase: 'start', tokens: 210_000 });
  assert.equal(dispatcher.statusText, 'Compacting the conversation…');
  s.ev.onCompact!({ phase: 'done', from: 210_000, to: 9_000 });
  s.ev.onCompact!({ phase: 'failed', error: LIMIT_TEXT, limited: true });
  assert.equal(dispatcher.statusText, '');
  assert.deepEqual(store.data.chat.map((c) => [c.kind, c.text]), [
    ['event', 'Compacted the Dispatcher conversation (210K → 9K).'],
    ['error', `Could not compact the Dispatcher conversation (${LIMIT_TEXT}). Nothing was lost; it can be compacted again later.`],
  ]);
  dispatcher.close();
});

/** Runs `fn` with the Dispatcher's session, and puts the picked size back. */
async function withDispatcher(fn: (s: AgentSession, pick: (n: number) => void, turn: (tokens: number) => Promise<void>) => Promise<void>) {
  dispatcher.close();
  const s = (dispatcher as unknown as { open(): AgentSession }).open();
  const turn = async (tokens: number) => { feed(s, assistant(tokens)); feed(s, result()); await tick(); };
  try { await fn(s, (n) => updateSettings({ dispatcherCompactAt: n }), turn); } finally {
    updateSettings({ dispatcherCompactAt: DISPATCHER_COMPACT_DEFAULT });
    dispatcher.close();
  }
}

test('T-0919: the Dispatcher compacts after a turn at 200K in a 250K window until another size is picked', () => withDispatcher(async (s, _pick, turn) => {
  assert.equal(windowOf(s), CONTEXT_WINDOW);
  s.send('One');
  await turn(COMPACT_AT - 1);
  assert.deepEqual(sent(), ['One']);
  s.send('Two');
  await turn(COMPACT_AT);
  assert.deepEqual(sent(), ['One', 'Two', compactCommand(DISPATCHER_COMPACT)]);
}));

test('T-0919: a picked size moves both compactions of an open Dispatcher, in the same conversation', () => withDispatcher(async (s, pick, turn) => {
  s.send('One');
  feed(s, { type: 'system', subtype: 'init', session_id: 'sid' });
  pick(400_000);
  s.send('Said during the turn');
  assert.equal(starts.length, 1, 'the turn goes on in its process');
  await turn(210_000);
  assert.ok(!sent().some((x) => x.startsWith('/compact')), 'not at the old size');
  await turn(210_000);
  s.send('Two');
  assert.equal(starts.length, 2);
  assert.deepEqual(sent(), ['Two']);
  assert.equal(dispatcher.session, s);
  assert.deepEqual([windowOf(s), store.data.dispatcher.window, s.options().resume], [450_000, 450_000, 'sid']);
  await turn(399_999);
  assert.deepEqual(sent(), ['Two']);
  s.send('Three');
  await turn(400_000);
  assert.deepEqual(sent(), ['Two', 'Three', compactCommand(DISPATCHER_COMPACT)]);
}));

test('T-0919: a smaller size picked during a turn compacts the Dispatcher as the turn ends', () => withDispatcher(async (s, pick, turn) => {
  s.send('One');
  pick(150_000);
  await turn(160_000);
  assert.deepEqual(sent(), ['One', compactCommand(DISPATCHER_COMPACT)]);
}));

test("the app's /compact asks to keep what matters for the session's role; without instructions it is bare", () => {
  assert.equal(compactCommand(), '/compact');
  assert.equal(compactCommand('  Keep\n the  task. '), '/compact Keep the task.');
  for (const text of [DISPATCHER_COMPACT, WORKER_COMPACT]) assert.doesNotMatch(compactCommand(text), /\n/);
  assert.match(DISPATCHER_COMPACT, /preferences.*tasks? with its ID.*Worker.*PRs.*decisions.*questions.*latest request/);
  assert.match(WORKER_COMPACT, /goal.*definition of done.*steps.*branch.*files changed.*PR.*constraints.*failing tests.*next steps/);

  workers.closeAll();
  const { w } = worker();
  assert.equal((workers.ensureSession(w) as AgentSession).cfg.compactInstructions, WORKER_COMPACT);
  workers.closeAll();
  const d = (dispatcher as unknown as { open(): AgentSession }).open();
  assert.equal(d.cfg.compactInstructions, DISPATCHER_COMPACT);
  d.compact();
  assert.deepEqual(sent(), [compactCommand(DISPATCHER_COMPACT)]);
  dispatcher.close();
});

test('T-0541: a turn that ends after a compaction failed says so, also when the failed /compact was a turn of its own', () => {
  const ends: { internal: boolean; queued?: boolean; compactFailed?: boolean }[] = [];
  const s = new AgentSession({ label: 'S', model: 'claude-opus-5-5', cwd: tmp, systemAppend: '', accountId: 'a1', resume: 'sid' }, {
    onTurnEnd: (r) => ends.push({ internal: r.internal, queued: r.queued, compactFailed: r.compactFailed }),
  });
  assert.equal(s.compactFirst(WORKER_TASK_COMPACT, WORKER_TASK_COMPACT + 30_000), true);
  s.send('[Task T-2] Next');
  // The /compact fails (12-18, T-0451: "Request was aborted"), and its turn ends as the compaction's.
  feed(s, status({ status: 'compacting' }));
  feed(s, status({ compact_result: 'failed', compact_error: 'API Error: Request was aborted.' }));
  feed(s, result({ result: 'API Error: Request was aborted.' }));
  assert.equal(ends.at(-1)?.internal, true);
  // The turn after it, the first the Worker manager judges, may only be Claude Code answering a notice.
  feed(s, assistant(WORKER_TASK_COMPACT + 31_000, 'Nothing more to do.'));
  feed(s, result({ result: 'Nothing more to do.' }));
  assert.deepEqual(ends.at(-1), { internal: false, queued: false, compactFailed: true });
  // Only that one: the turn after it is judged as usual.
  s.send('Go on');
  feed(s, assistant(WORKER_TASK_COMPACT + 32_000, 'Working.'));
  feed(s, result({ result: 'Working.' }));
  assert.equal(ends.at(-1)?.compactFailed, false);
  s.close();
});

test("T-0541: an idle Worker's failed compaction does not mark the next task's turn", () => {
  const ends: { internal: boolean; compactFailed?: boolean }[] = [];
  const s = new AgentSession({ label: 'S', model: 'claude-opus-5-5', cwd: tmp, systemAppend: '', accountId: 'a1', resume: 'sid' }, {
    onTurnEnd: (r) => ends.push({ internal: r.internal, compactFailed: r.compactFailed }),
  });
  assert.equal(s.compactFirst(WORKER_TASK_COMPACT, WORKER_TASK_COMPACT + 30_000, 'while idle'), true);
  feed(s, status({ status: 'compacting' }));
  feed(s, status({ compact_result: 'failed', compact_error: 'API Error: Request was aborted.' }));
  feed(s, result({ result: 'API Error: Request was aborted.' }));
  assert.equal(ends.at(-1)?.internal, true);
  s.send('[Task T-3] Later');
  feed(s, assistant(WORKER_TASK_COMPACT + 31_000, 'Working.'));
  feed(s, result({ result: 'Working.' }));
  assert.deepEqual(ends.at(-1), { internal: false, compactFailed: false });
  s.close();
});

/** A session that also keeps every turn end it reports. */
function openWithTurns() {
  const events: CompactEvent[] = [];
  const ends: { text: string; internal: boolean }[] = [];
  const s = new AgentSession({ label: 'S', model: 'claude-opus-5-5', cwd: tmp, systemAppend: '', accountId: 'a1', resume: null }, {
    onCompact: (e) => events.push(e),
    onTurnEnd: (r) => ends.push({ text: r.text, internal: r.internal }),
  });
  s.start();
  return { s, events, ends };
}

test("a report that ends after a /compact went out is the agent's turn, and the compaction after it is still the compaction's (T-0134)", () => {
  const { s, events, ends } = openWithTurns();
  s.send('Task one');
  feed(s, assistant(COMPACT_AT));
  feed(s, result());
  assert.deepEqual(sent(), ['Task one', '/compact']);
  // Claude Code was already on the next message when the /compact went in: that turn ends first, with a report.
  const report = 'RESULT: Merged\nPR: https://github.com/o/r/pull/180';
  feed(s, assistant(COMPACT_AT + 100, report));
  feed(s, result({ result: report }));
  assert.deepEqual(ends.at(-1), { text: report, internal: false });
  assert.equal(events.some((e) => e.phase === 'failed'), false, 'the report is no failed compaction');
  feed(s, status({ status: 'compacting' }));
  feed(s, boundary(COMPACT_AT + 100, 9_000));
  feed(s, result());
  assert.deepEqual(ends.at(-1), { text: '', internal: true });
  assert.deepEqual(events.at(-1), { phase: 'done', from: COMPACT_AT + 100, to: 9_000 });
});

test('a turn that said nothing starts no compaction, even above the threshold; the next turn that says something does', () => {
  const { s } = openWithTurns();
  s.send('Task one');
  feed(s, assistant(COMPACT_AT, ''));
  feed(s, result());
  assert.deepEqual(sent(), ['Task one'], 'a turn Claude Code ends for a notice may have the next message behind it');
  s.send('Go on');
  feed(s, assistant(COMPACT_AT));
  feed(s, result());
  assert.deepEqual(sent(), ['Task one', 'Go on', '/compact']);
});

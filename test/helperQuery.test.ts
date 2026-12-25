// The small helper model calls share one account choice, one time limit and one reading of the answer (T-0642).
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { StoredAccount } from '../src/main/settings';
import { accounts } from '../src/main/accounts';
import { adviseOnQuestion } from '../src/main/agents/advisor';
import { judgeDecision } from '../src/main/agents/awayJudge';
import { suggestFromDecision } from '../src/main/agents/memorySuggest';
import { guessWhy } from '../src/main/agents/permissionGuess';
import { cancelPublish, publishExport } from '../src/main/exportMd';
import { helperQuery, helperRun, type HelperAsk } from '../src/main/helperQuery';
import { writeBotMemory } from '../src/main/memory';
import { proposeFileTidy, tidyNightly } from '../src/main/memoryTidy';
import { loadSettings } from '../src/main/settings';
import { store } from '../src/main/store';
import { summarizeDay } from '../src/main/today';
import { cancelCorrection, correctSpoken } from '../src/main/voice/correct';
import { helperAnswer } from '../src/shared/helperAnswer';
import { ALLOW, type Bot, type Decision, type Task } from '../src/shared/types';
import { dayKey } from '../src/shared/today';

delete process.env.OMA_FAKE_AGENT;
const later = () => new Date(Date.now() + 3_600_000).toISOString();
const iso = new Date().toISOString();
const day = dayKey(new Date());
/** Every model a helper runs on, each held by its own weekly limit. */
const HELD = () => ({ opus: later(), haiku: later(), sonnet: later() });
const account = (id: string, over: Partial<StoredAccount> = {}) => ({ id, label: id, kind: 'token', plan: 'team', provider: 'claude', tokenEnc: Buffer.from(id).toString('base64'), limitedUntil: null, lastAssignedAt: null, ...over }) as unknown as StoredAccount;
const use = (...list: StoredAccount[]) => { loadSettings().accounts = list; };
const assigned = () => accounts.list().filter((a) => a.lastAssignedAt).map((a) => a.id);

type Call = { prompt: string; options: Record<string, unknown> & { abortController: AbortController; model: string } };
/** A model that says `messages`, or nothing for ever; no process runs. */
function fake(messages: unknown[] | null) {
  const calls: Call[] = [];
  const ask = ((c: Call) => {
    calls.push(c);
    return (async function* () { if (!messages) await new Promise(() => {}); yield* messages!; })();
  }) as unknown as HelperAsk;
  return { ask, calls };
}
const says = (structured_output: unknown) => [{ type: 'result', subtype: 'success', result: '', structured_output }];
const writes = (out: unknown) => [{ type: 'result', subtype: 'success', result: `Here it is:\n${JSON.stringify(out)}` }];
async function until(check: () => boolean, what: string) {
  for (const end = Date.now() + 5000; !check();) {
    if (Date.now() > end) assert.fail(`never came: ${what}`);
    await new Promise((r) => setImmediate(r));
  }
}

const decision = (id: string, over: Partial<Decision> = {}) => ({
  id, source: 'permission', title: 'Run a command', detail: null, code: 'npm test', options: [], answer: null, taskId: null, workerId: 'W-1', status: 'pending', ...over,
}) as unknown as Decision;
const NOTES = '# Preferences\n\n- Short reports, please _(2026-12-01)_\n- Short reports _(2026-12-02)_\n';
const HEARD = 'please open the dispather panel now';

/** The eight calls: how each is asked, an answer it takes, and what then came of it. */
let n = 0;
const CALLS: Record<string, { out: unknown; run: (ask: HelperAsk, limitMs?: number) => Promise<unknown>; none: unknown; got: (r: unknown) => boolean }> = {
  advisor: {
    out: { canAnswer: true, answer: 'Red', basis: 'It said so.' }, none: null, got: (r) => (r as { answer: string } | null)?.answer === 'Red',
    run: (ask, ms) => adviseOnQuestion({ workerId: 'W-1', taskTitle: 'Pick', question: 'Which?', options: ['Red'] }, undefined, ask, ms),
  },
  'away judge': {
    out: { allow: true, reason: 'Needed.', user: false }, none: null, got: (r) => (r as { answer: string } | null)?.answer === ALLOW,
    run: (ask, ms) => judgeDecision(decision('d'), null, ask, ms),
  },
  'memory suggestion': {
    out: { remember: true, duplicate: false, confidence: 'high', scope: 'preference', text: 'Buttons are always red.', reason: 'It helps.' }, none: 0, got: (r) => r === 1,
    run: async (ask, ms) => {
      store.data.memorySuggestions = [];
      let call: Call | null = null;
      const seen = ((c: Call) => { call = c; return (ask as unknown as (c: Call) => unknown)(c); }) as unknown as HelperAsk;
      suggestFromDecision(decision(`s${++n}`, { source: 'question', title: 'Which colour?', answer: 'Always red' }), seen, ms);
      const signal = (call as Call | null)?.options.abortController.signal;
      if (signal) await until(() => signal.aborted || !!store.data.memorySuggestions.length, 'a card, or the time limit');
      return store.data.memorySuggestions.length;
    },
  },
  'permission guess': {
    out: { why: 'To check the change', out: 'nothing' }, none: undefined, got: (r) => r === 'To check the change',
    run: async (ask, ms) => {
      const d = decision(`g${++n}`, { brief: { risks: [] } as unknown as Decision['brief'] });
      store.data.decisions = [d];
      guessWhy(d.id, { task: null, step: null, said: null, call: 'npm test' }, ask, ms);
      await until(() => !store.data.decisions[0].brief?.guessing, 'the end of the guess');
      return store.data.decisions[0].brief?.why || undefined;
    },
  },
  'memory tidy': {
    out: { text: '# Preferences\n\n- Short reports _(2026-12-02)_\n' }, none: 'refused', got: (r) => /Short reports/.test(String(r)),
    run: async (ask, ms) => proposeFileTidy('preferences.md', ask, ms).then((p) => p.text, () => 'refused'),
  },
  today: {
    out: { topics: [{ key: 't:viewer', text: 'Zoom was added.', tasks: [] }] }, none: undefined, got: (r) => r === 'Zoom was added.',
    run: async (ask, ms) => {
      store.data.today = {};
      return Object.values(await summarizeDay(day, true, ask, ms))[0]?.text;
    },
  },
  'voice correction': {
    out: { text: 'please open the Dispatcher panel now' }, none: undefined, got: (r) => r === 'please open the Dispatcher panel now',
    run: async (ask, ms) => (await correctSpoken(HEARD, 'chat', ask, ms))?.text,
  },
  publish: {
    out: 'https://claude.ai/artifact/abc', none: undefined, got: (r) => r === 'https://claude.ai/artifact/abc',
    run: async (ask, ms) => { const r = await publishExport('# Work', 'Work', [], ask, ms); return r.ok ? r.url : undefined; },
  },
};
const answer = (name: string) => (name === 'publish' ? [{ type: 'result', subtype: 'success', result: CALLS.publish.out }] : says(CALLS[name].out));
const JSON_CALLS = Object.keys(CALLS).filter((name) => name !== 'publish');

beforeEach(() => {
  store.data.tasks = [{
    id: 'T-0001', title: 'Add zoom', prompt: '', kind: 'code', repo: 'demo', topic: 'Viewer', workerId: 'W-01', status: 'done', branch: null, prUrl: null, prState: null,
    summary: 'Zoom added.', files: [], createdAt: iso, updatedAt: iso, finishedAt: iso, reviewSyncedAt: null, seenCommentIds: [], afterTaskId: null,
  } as unknown as Task];
  const mem = path.join(process.env.OMA_HOME!, 'memory');
  fs.mkdirSync(mem, { recursive: true });
  fs.writeFileSync(path.join(mem, 'preferences.md'), NOTES);
  loadSettings().voiceTerms = ['Dispatcher'];
  use(account('free', { kind: 'login', tokenEnc: '' }));
});

for (const [name, c] of Object.entries(CALLS)) {
  test(`helperQuery: ${name} asks its model once and uses the answer`, async () => {
    const { ask, calls } = fake(answer(name));
    const r = await c.run(ask);
    assert.equal(calls.length, 1);
    assert.ok(c.got(r), `got ${JSON.stringify(r)}`);
  });

  test(`helperQuery: ${name} is not asked on an account that is off or held by the model's weekly limit`, async () => {
    for (const over of [{ modelLimits: HELD() }, { paused: true }, { limitedUntil: later() }]) {
      use(account('login', { kind: 'login', tokenEnc: '', ...over }));
      const { ask, calls } = fake(answer(name));
      assert.deepEqual(await c.run(ask), c.none);
      assert.equal(calls.length, 0, JSON.stringify(over));
      assert.deepEqual(assigned(), []);
    }
  });

  test(`helperQuery: ${name} ends at its time limit though the process hangs`, async () => {
    const { ask, calls } = fake(null);
    assert.deepEqual(await c.run(ask, 20), c.none);
    assert.deepEqual(calls.map((x) => x.options.abortController.signal.aborted), [true]);
  });
}

for (const name of JSON_CALLS) {
  test(`helperQuery: ${name} reads an answer that came as text`, async () => {
    const r = await CALLS[name].run(fake(writes(CALLS[name].out)).ask);
    assert.ok(CALLS[name].got(r), `got ${JSON.stringify(r)}`);
  });

  test(`helperQuery: ${name} takes the account its model can run on`, async () => {
    use(account('held', { modelLimits: HELD() }), account('off', { paused: true }), account('open'));
    const { ask, calls } = fake(answer(name));
    await CALLS[name].run(ask);
    assert.equal(calls.length, 1);
    assert.deepEqual(assigned(), ['open']);
  });
}

test('helperQuery: the models stay as they were: the settings\' Claude model, and the two calls with their own', async () => {
  loadSettings().dispatcherModel = 'claude-opus-5-5';
  const used: Record<string, string> = {};
  for (const name of Object.keys(CALLS)) {
    const { ask, calls } = fake(answer(name));
    await CALLS[name].run(ask);
    used[name] = calls[0].options.model;
  }
  const { today, 'voice correction': voice, ...rest } = used;
  assert.deepEqual([today, voice], ['claude-haiku-5-5', 'claude-haiku-5-5']);
  assert.deepEqual([...new Set(Object.values(rest))], ['claude-opus-5-5']);
});

test('helperQuery: a publish keeps its own session options, and says why the claude.ai account cannot run it', async () => {
  const { ask, calls } = fake(answer('publish'));
  assert.equal((await publishExport('# Work', 'Work', [], ask)).ok, true);
  const o = calls[0].options as unknown as { maxTurns: number; effort?: string; outputFormat?: unknown; tools: string[]; canUseTool?: unknown; env: NodeJS.ProcessEnv; cwd: string };
  assert.deepEqual([o.maxTurns, o.effort, o.outputFormat, typeof o.canUseTool], [20, undefined, undefined, 'function']);
  assert.ok(o.tools.includes('Artifact') && o.env.CLAUDE_CODE_ARTIFACT && /oma-export-/.test(o.cwd));
  use(account('login', { kind: 'login', tokenEnc: '', paused: true }), account('open'));
  assert.deepEqual(await publishExport('# Work', 'Work', [], ask), { ok: false, why: 'failed', msg: 'the claude.ai account is off' });
  use(account('login', { kind: 'login', tokenEnc: '', modelLimits: HELD() }), account('open'));
  assert.match(((await publishExport('# Work', 'Work', [], ask)) as { msg: string }).msg, /at its limit until/);
  use(account('open'));
  assert.deepEqual(await publishExport('# Work', 'Work', [], ask), { ok: false, why: 'login' });
  assert.equal(calls.length, 1);
});

test('helperQuery: a publish that is late, or whose session failed, says so', async () => {
  assert.deepEqual(await publishExport('# Work', 'Work', [], fake(null).ask, 20), { ok: false, why: 'failed', msg: 'timeout' });
  assert.deepEqual(await publishExport('# Work', 'Work', [], fake([{ type: 'result', subtype: 'error_max_turns' }]).ask), { ok: false, why: 'failed', msg: 'error_max_turns' });
});

test('helperQuery: closing the dialog, or a second publish, ends the one that runs', async () => {
  const cancelled = { ok: false, why: 'failed', msg: 'cancelled' };
  const a = fake(null), b = fake(null);
  const first = publishExport('# Work', 'Work', [], a.ask);
  const second = publishExport('# Work', 'Work', [], b.ask);
  assert.deepEqual(await first, cancelled);
  assert.equal(b.calls[0].options.abortController.signal.aborted, false);
  cancelPublish();
  assert.deepEqual(await second, cancelled);
  assert.deepEqual([a, b].map((x) => x.calls[0].options.abortController.signal.aborted), [true, true]);
});

test('helperQuery: going on without the voice correction ends it', async () => {
  const { ask, calls } = fake(null);
  const wait = correctSpoken(HEARD, 'chat', ask);
  cancelCorrection('other');
  assert.equal(calls[0].options.abortController.signal.aborted, false);
  cancelCorrection('chat');
  assert.equal(await wait, null);
  assert.equal(calls[0].options.abortController.signal.aborted, true);
});

test('helperQuery: a nightly tidy with no account for its model assigns none and is not the day\'s try', async () => {
  use(account('a', { modelLimits: HELD() }));
  const { ask, calls } = fake(says({ text: '# Bot release\n\n- a note that is long enough\n' }));
  const bot = { id: 'b1', name: 'release', job: 'Release', memory: { nightly: true } } as unknown as Bot;
  store.data.bots = [bot];
  writeBotMemory('release', `# Bot release\n\n${'- a note that is long enough\n'.repeat(100)}`);
  const at = new Date();
  at.setHours(12, 0, 0, 0);
  await tidyNightly(at, ask);
  assert.deepEqual([calls.length, assigned(), store.data.bots[0].memory?.triedAt], [0, [], undefined]);
  // The same bot is due: with a free account it is tidied.
  use(account('a'));
  await tidyNightly(at, ask);
  assert.deepEqual([calls.length, assigned(), store.data.bots[0].memory?.triedAt], [1, ['a'], at.toISOString()]);
});

test('helperQuery: a call says how it ended, and its cost is the Dispatcher\'s', async () => {
  const call = { name: 'test', prompt: 'Hi', limitMs: 1000 };
  const usd = () => Object.values(store.data.dispatcher.spend ?? {}).reduce((sum, s) => sum + s.costUsd, 0);
  const before = usd();
  assert.deepEqual(await helperRun({ ...call, ask: fake([{ type: 'result', subtype: 'success', result: 'Hello', total_cost_usd: 2 }]).ask }), { ok: true, text: 'Hello', answer: null });
  assert.equal(usd() - before, 2);
  assert.deepEqual(await helperRun({ ...call, ask: fake([]).ask }), { ok: false, why: 'failed' });
  const throws = (() => { throw new Error('no process'); }) as unknown as HelperAsk;
  assert.deepEqual(await helperRun({ ...call, ask: throws }), { ok: false, why: 'failed', msg: 'no process' });
  const stop = new AbortController();
  const wait = helperRun({ ...call, signal: stop.signal, ask: fake(null).ask });
  stop.abort();
  assert.deepEqual(await wait, { ok: false, why: 'stopped' });
  assert.equal(await helperQuery({ ...call, schema: {}, ask: fake([]).ask }), null);
});

test('helperQuery: an answer is the structured output, else the JSON in the text, else none', () => {
  assert.deepEqual(helperAnswer({ structured_output: { a: 1 }, result: '{"a":2}' }), { a: 1 });
  assert.deepEqual(helperAnswer({ result: 'Sure:\n```json\n{"a":2}\n```' }), { a: 2 });
  for (const result of [undefined, '', 'no', '{broken}']) assert.equal(helperAnswer({ result }), null);
});

test('helperQuery: only it and the agents\' session start Claude Code', () => {
  const files = fs.readdirSync('src/main', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'));
  const start = files.filter((f) => /import \{[^}]*\bquery\b[^}]*\} from '@anthropic-ai\/claude-agent-sdk'/.test(fs.readFileSync(path.join('src/main', f), 'utf8')));
  assert.deepEqual(start.map((f) => f.replace(/\\/g, '/')).sort(), ['agents/session.ts', 'helperQuery.ts']);
});

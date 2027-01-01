// The Dispatcher's tools for what only the window could change (T-0881): what each changes, refuses and leaves to a card.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { accounts } from '../src/main/accounts';
import { boardTools } from '../src/main/agents/board/list';
import { dispatcher } from '../src/main/agents/dispatcher';
import { AgentSession } from '../src/main/agents/session';
import { workers } from '../src/main/agents/workers';
import { automations } from '../src/main/automations';
import { bots } from '../src/main/bots';
import { userAnswer } from '../src/main/ipc/decisions';
import { loadSettings } from '../src/main/settings';
import { store } from '../src/main/store';
import { awayVerdict } from '../src/shared/awayMode';
import type { Decision, Task, Worker } from '../src/shared/types';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-board-changes-'));
process.env.OMA_DATA_DIR = tmp;
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({
  home: path.join(tmp, 'home'), language: 'en', claudeRules: false, claudeMemory: false, selfReview: false,
  accounts: [{ id: 'acc', label: 'Test', kind: 'login', plan: 'team' }, { id: 'two', label: 'Second', kind: 'login', plan: 'team' }],
}));
AgentSession.prototype.send = function () { this.busy = true; this.ev.onStatus?.('busy', ''); };

const at = new Date().toISOString();
const auto = (on: boolean) => { (dispatcher as unknown as { auto: boolean }).auto = on; };
async function call(name: string, args: Record<string, unknown>) {
  const x = (boardTools(dispatcher) as unknown as { name: string; handler(a: unknown, x: unknown): Promise<{ content: { text?: string }[]; isError?: boolean }> }[]).find((y) => y.name === name)!;
  const r = await x.handler(args, {});
  return { text: r.content.map((c) => c.text ?? '').join(''), error: !!r.isError };
}
const cards = () => store.data.decisions.filter((d) => d.status === 'pending' && d.change);
/** The one card that waits, after checking that Away leaves it to the user. */
function onlyCard(): Decision {
  assert.equal(cards().length, 1);
  const [d] = cards();
  assert.equal(d.userOnly, true);
  assert.equal(awayVerdict(d, { limited: false, botPlan: false } as never).kind, 'wait');
  return d;
}
const press = (d: Decision, i = 0, say = '') => userAnswer(d.id, d.options[i].label, undefined, false, say);
const task = (over: Partial<Task>): Task => {
  const x = { id: `T-${store.data.tasks.length + 1}`, title: 'Job', prompt: 'Do it.', kind: 'other', status: 'done', workerId: null, repo: null, dependsOn: [], createdAt: at, updatedAt: at, ...over } as Task;
  store.data.tasks.push(x);
  return x;
};
const worker = (over: Partial<Worker>): Worker => {
  const w = { id: `W-${store.data.workers.length + 1}`, title: 'Worker', model: 'claude-opus-5-5', accountId: null, sessionId: null, cwd: tmp, repo: null, status: 'idle', statusText: '', contextTokens: 0, taskIds: [], createdAt: at, lastActiveAt: at, knowledge: '', ...over } as Worker;
  store.data.workers.push(w);
  return w;
};

beforeEach(() => {
  dispatcher.close();
  auto(false);
  Object.assign(store.data, { decisions: [], tasks: [], workers: [], scripts: [], memos: [], chat: [], automations: [], mergeQueue: [] });
  store.data.repos = ['demo', 'web'].map((name) => {
    const dir = path.join(tmp, name);
    fs.mkdirSync(path.join(dir, '.claude', 'skills', 'check'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.claude', 'skills', 'check', 'SKILL.md'), '---\nname: check\ndescription: Checks it.\n---\nCheck.\n');
    return { name, url: `https://example.com/${name}.git`, path: dir, description: '', defaultBranch: 'main', addedAt: at } as never;
  });
});

test('boardChanges: a turn the user did not start changes nothing without their quoted words', async () => {
  auto(true);
  store.chat('user', 'Please set the base port of demo to 4000.');
  const w = worker({});
  const x = task({ kind: 'other' });
  for (const [name, args] of [
    ['repo_settings', { changes: [{ repo: 'demo', base_port: 4000 }] }], ['app_settings', { set: { maxWorkers: 2 } }],
    ['saved_scripts', { action: 'save', name: 'a', command: 'b' }], ['memos', { action: 'add', text: 'a' }],
    ['bots', { action: 'pause', bot: 'x' }], ['set_account', { account: 'Test', state: 'off' }],
    ['update_automation', { id: 'x', enabled: false }], ['rerun_task', { task_id: x.id }], ['merge_queue', { task_id: x.id, action: 'add' }],
    ['archive_worker', { worker_id: w.id }], ['pick_attempt', { task_id: x.id }],
  ] as [string, Record<string, unknown>][]) {
    for (const said of [undefined, 'words the user never wrote']) {
      const r = await call(name, { ...args, user_said: said });
      assert.equal(r.error, true, `${name}: ${r.text}`);
      assert.match(r.text, /user_said|user's|user did not/i, name);
    }
  }
  assert.equal(cards().length + store.data.memos!.length, 0);
  assert.equal(store.repo('demo')!.basePort, undefined);
  const ok = await call('repo_settings', { changes: [{ repo: 'demo', base_port: 4000 }], user_said: 'set the base port of demo to 4000' });
  assert.equal(ok.error, false, ok.text);
  assert.equal(store.repo('demo')!.basePort, 4000);
});

test('boardChanges: repo_settings changes harmless values of several repositories at once and says old and new', async () => {
  const r = await call('repo_settings', { changes: [{ repo: 'demo', base_port: 4000, port_step: 10, default_skills: ['check'] }, { repo: 'web', description: 'The site' }] });
  assert.equal(r.error, false, r.text);
  assert.match(r.text, /demo base_port: 0 → 4000/);
  assert.match(r.text, /web description: "" → The site/);
  assert.deepEqual([store.repo('demo')!.basePort, store.repo('demo')!.portStep, store.repo('demo')!.skills, store.repo('web')!.description], [4000, 10, ['check'], 'The site']);
  assert.equal(cards().length, 0);
  const list = (await call('repo_settings', {})).text;
  assert.match(list, /- demo[\s\S]*base_port: 4000, port_step: 10[\s\S]*- web\n {2}description: The site/);
  assert.match((await call('repo_settings', { changes: [{ repo: 'demo', base_port: 0 }] })).text, /4000 → 0/);
  assert.equal(store.repo('demo')!.basePort, undefined);
});

test('boardChanges: repo_settings changes nothing when one value of the call is wrong', async () => {
  for (const [bad, why] of [
    [{ repo: 'nope', description: 'x' }, /No registered repository named "nope"/], [{ repo: 'web', base_port: 80 }, /base_port is/],
    [{ repo: 'web', default_skills: ['none'] }, /has no skill none/], [{ repo: 'demo', description: 'y' }, /named twice/],
    [{ repo: 'web', setup: 'API_KEY=sk-abcdefghijklmnopqrstuvwxyz123456 x' }, /password, a token or a key/],
  ] as [Record<string, unknown>, RegExp][]) {
    const r = await call('repo_settings', { changes: [{ repo: 'demo', description: 'New' }, bad] });
    assert.equal(r.error, true);
    assert.match(r.text, why);
  }
  assert.deepEqual([store.repo('demo')!.description, cards().length], ['', 0]);
});

test('boardChanges: a setup or run command is stored only by the user\'s press on a card that shows it', async () => {
  const r = await call('repo_settings', { changes: [{ repo: 'demo', setup: 'npm ci', run: 'npm start' }, { repo: 'web', setup: 'pnpm i' }] });
  assert.match(r.text, /Nothing of it is done until they press it/);
  const d = onlyCard();
  assert.match(d.code!, /npm ci[\s\S]*npm start[\s\S]*pnpm i/);
  assert.deepEqual([store.repo('demo')!.setup, store.repo('web')!.setup], [undefined, undefined]);
  // Asked again it is the same card, and no tool of the Dispatcher's settles it.
  assert.match((await call('repo_settings', { changes: [{ repo: 'demo', setup: 'npm ci', run: 'npm start' }, { repo: 'web', setup: 'pnpm i' }] })).text, /already asks/);
  assert.equal((await call('close_decision', { decision_id: d.id, answer: d.options[0].label })).error, true);
  assert.equal(store.repo('demo')!.setup, undefined);
  press(onlyCard());
  assert.deepEqual([store.repo('demo')!.setup, store.repo('demo')!.run, store.repo('web')!.setup], ['npm ci', 'npm start', 'pnpm i']);
});

test('boardChanges: a declined card, words with the press and a value changed since leave a command as it was', async () => {
  const ask = () => call('repo_settings', { changes: [{ repo: 'demo', setup: 'npm ci' }] });
  await ask();
  press(onlyCard(), 1);
  assert.equal(store.repo('demo')!.setup, undefined);
  await ask();
  press(onlyCard(), 0, 'but with pnpm');
  assert.equal(store.repo('demo')!.setup, undefined);
  await ask();
  store.repo('demo')!.setup = 'typed by the user';
  press(onlyCard());
  assert.equal(store.repo('demo')!.setup, 'typed by the user');
});

test('boardChanges: a repository leaves the list only by the user\'s press, and not with an open task', async () => {
  const x = task({ kind: 'code', repo: 'web', status: 'running' });
  assert.equal((await call('repo_settings', { remove: 'web' })).error, true);
  x.status = 'done';
  assert.equal((await call('repo_settings', { remove: 'nope' })).error, true);
  assert.equal((await call('repo_settings', { remove: 'web' })).error, false);
  const d = onlyCard();
  assert.ok(store.repo('web'));
  press(d);
  for (let i = 0; i < 200 && store.repo('web'); i++) await new Promise((r) => { setImmediate(r); });
  assert.ok(!store.repo('web'));
  assert.ok(fs.existsSync(path.join(tmp, 'web')), 'its clone stays');
});

test('boardChanges: app_settings changes a harmless setting now and a guarded one by the card', async () => {
  loadSettings().maxWorkers = 3;
  const budget = loadSettings().dayBudgetUsd;
  const r = await call('app_settings', { set: { maxWorkers: 4, dayBudgetUsd: 25 } });
  assert.equal(r.error, false, r.text);
  assert.match(r.text, /maxWorkers: 3 → 4/);
  assert.deepEqual([loadSettings().maxWorkers, loadSettings().dayBudgetUsd], [4, budget]);
  press(onlyCard());
  assert.equal(loadSettings().dayBudgetUsd, 25);
  assert.equal((await call('app_settings', { set: { maxWorkers: 2, askUnsure: false } })).error, true);
  assert.equal(loadSettings().maxWorkers, 4);
  assert.match((await call('app_settings', {})).text, /maxWorkers: 4/);
  assert.match((await call('app_settings', { set: { dispatcherCompactAt: 400_000 } })).text, /dispatcherCompactAt: 200000 → 400000/);
  assert.equal(loadSettings().dispatcherCompactAt, 400_000);
});

test('boardChanges: saved_scripts saves, replaces and removes a script only by the card', async () => {
  assert.equal((await call('saved_scripts', { action: 'save', name: 'deploy' })).error, true);
  assert.equal((await call('saved_scripts', { action: 'save', name: 'deploy', command: 'x', repo: 'nope' })).error, true);
  assert.equal((await call('saved_scripts', { action: 'remove', name: 'deploy' })).error, true);
  await call('saved_scripts', { action: 'save', name: 'deploy', command: 'npm run deploy', repo: 'demo' });
  assert.equal(onlyCard().code, 'npm run deploy');
  assert.equal(store.data.scripts!.length, 0);
  press(onlyCard());
  assert.deepEqual(store.data.scripts!.map((s) => [s.name, s.repo, s.cmd]), [['deploy', 'demo', 'npm run deploy']]);
  await call('saved_scripts', { action: 'save', name: 'deploy', command: 'npm run ship', repo: 'demo' });
  assert.equal(store.data.scripts![0].cmd, 'npm run deploy');
  press(onlyCard());
  assert.deepEqual(store.data.scripts!.map((s) => s.cmd), ['npm run ship']);
  store.data.scripts![0].cmd = 'TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123456789 x';
  assert.doesNotMatch((await call('saved_scripts', { action: 'list' })).text, /ghp_/);
  await call('saved_scripts', { action: 'remove', name: 'deploy', repo: 'demo' });
  assert.equal(store.data.scripts!.length, 1);
  press(onlyCard());
  assert.equal(store.data.scripts!.length, 0);
});

test('boardChanges: memos reaches only the memos the user shares', async () => {
  store.data.memos = [{ id: 'own', text: 'private words', shared: false, createdAt: at, updatedAt: at }];
  await call('memos', { action: 'add', text: 'Buy milk' });
  const m = store.data.memos.find((x) => x.shared)!;
  assert.equal(m.text, 'Buy milk');
  const list = (await call('memos', { action: 'list' })).text;
  assert.match(list, /Buy milk/);
  assert.doesNotMatch(list, /private/);
  for (const action of ['edit', 'unshare', 'remove']) assert.equal((await call('memos', { action, id: 'own', text: 'x' })).error, true, action);
  assert.equal((await call('memos', { action: 'edit', id: m.id, text: ' ' })).error, true);
  assert.match((await call('memos', { action: 'edit', id: m.id, text: 'Buy tea' })).text, /It was:\nBuy milk/);
  await call('memos', { action: 'unshare', id: m.id });
  assert.deepEqual(store.data.memos.map((x) => [x.text, x.shared]), [['private words', false], ['Buy tea', false]]);
  await call('memos', { action: 'add', text: 'Gone soon' });
  assert.match((await call('memos', { action: 'remove', id: store.data.memos.at(-1)!.id })).text, /Gone soon/);
  assert.equal(store.data.memos.length, 2);
});

test('boardChanges: bots pauses and resumes a bot; building one needs a repository and a request', async () => {
  const b = bots.add({ name: 'nightly', repo: 'demo', job: 'Check things.', permission: 'auto', telegram: false, template: 'custom', triggers: [] });
  try {
    assert.match((await call('bots', { action: 'list' })).text, /nightly \(demo\)/);
    assert.match((await call('bots', { action: 'pause', bot: 'nightly' })).text, /on → paused/);
    assert.equal(bots.list().find((x) => x.id === b.id)!.paused, true);
    assert.match((await call('bots', { action: 'resume', bot: 'nightly' })).text, /paused → on/);
    for (const a of [{ action: 'pause', bot: 'nope' }, { action: 'run' }, { action: 'build', repo: 'demo' }, { action: 'build', request: 'x', repo: 'nope' }]) assert.equal((await call('bots', a)).error, true, JSON.stringify(a));
    assert.equal(store.data.tasks.length, 0);
  } finally { bots.remove(b.id); }
});

test('boardChanges: set_account switches and renames an account, never onto another\'s name', async () => {
  assert.match((await call('set_account', { account: 'Second', state: 'off' })).text, /Second: .+ → off/);
  assert.match((await call('set_account', { account: 'Second', state: 'on' })).text, /off → on/);
  assert.equal((await call('set_account', { account: 'Second', label: 'Test' })).error, true);
  assert.equal((await call('set_account', { account: 'Nobody', state: 'off' })).error, true);
  assert.equal((await call('set_account', { account: 'Second' })).error, true);
  assert.match((await call('set_account', { account: 'Second', label: 'Spare' })).text, /Second → Spare/);
  assert.equal(accounts.list().find((x) => x.id === 'two')!.label, 'Spare');
});

test('boardChanges: update_automation keeps the fields left out and refuses a wrong id, repository or a bot\'s trigger', async () => {
  await call('create_automation', { title: 'Daily', prompt: 'Look.', trigger: 'daily', time: '08:00' });
  const x = automations.list()[0];
  const r = await call('update_automation', { id: x.id, time: '10:30', enabled: false });
  assert.equal(r.error, false, r.text);
  assert.match(r.text, /enabled: true → false/);
  const y = automations.list()[0];
  assert.deepEqual([y.id, y.prompt, y.enabled, (y.trigger as { time: string }).time], [x.id, 'Look.', false, '10:30']);
  assert.equal((await call('update_automation', { id: 'nope', enabled: true })).error, true);
  assert.equal((await call('update_automation', { id: x.id })).error, true);
  assert.equal((await call('update_automation', { id: x.id, repo: 'nope' })).error, true);
  y.botId = 'b';
  assert.match((await call('update_automation', { id: x.id, enabled: true })).text, /bot's trigger/);
  assert.equal(automations.list()[0].enabled, false);
});

test('boardChanges: rerun_task runs only an ended task again', async () => {
  const assign = workers.assign;
  workers.assign = async () => null as never;
  try {
    const open = task({ status: 'running' });
    assert.equal((await call('rerun_task', { task_id: open.id })).error, true);
    assert.equal((await call('rerun_task', { task_id: 'T-404' })).error, true);
    assert.equal(store.data.tasks.length, 1);
    const ended = task({ status: 'failed' });
    const r = await call('rerun_task', { task_id: ended.id, new_worker: true, request: 'Do it better.' });
    assert.equal(r.error, false, r.text);
    assert.match(store.data.tasks.at(-1)!.prompt, /Do it better/);
  } finally { workers.assign = assign; }
});

test('boardChanges: merge_queue refuses a task with nothing ready to merge and one not waiting', async () => {
  const x = task({ kind: 'code', repo: 'demo' });
  assert.equal((await call('merge_queue', { task_id: x.id, action: 'add' })).error, true);
  assert.equal((await call('merge_queue', { task_id: x.id, action: 'remove' })).error, true);
  assert.equal((await call('merge_queue', { task_id: 'T-404', action: 'add' })).error, true);
  store.data.mergeQueue = [{ taskId: x.id, at } as never];
  assert.match((await call('merge_queue', { task_id: x.id, action: 'remove' })).text, /is out of the merge queue/);
  assert.equal(store.data.mergeQueue!.some((e) => e.taskId === x.id && !e.left), false);
});

test('boardChanges: archive_worker archives an idle Worker and leaves a busy one', async () => {
  const busy = worker({ status: 'running' });
  const x = task({ status: 'running', workerId: busy.id });
  busy.taskIds.push(x.id);
  assert.equal((await call('archive_worker', { worker_id: busy.id })).error, true);
  assert.equal(busy.status, 'running');
  assert.equal((await call('archive_worker', { worker_id: 'W-404' })).error, true);
  const idle = worker({});
  assert.match((await call('archive_worker', { worker_id: idle.id })).text, /^Archived/);
  assert.equal(idle.status, 'archived');
  assert.match((await call('archive_worker', { worker_id: idle.id })).text, /archived already/);
});

test('boardChanges: pick_attempt picks one attempt of a finished comparison, once', async () => {
  const send = workers.send;
  const told: string[] = [];
  workers.send = async (id: string) => { told.push(id); return 'sent'; };
  try {
    const [a, b] = [worker({}), worker({})].map((w) => task({ kind: 'code', repo: 'demo', workerId: w.id, compare: { group: 'g', picked: null } as never }));
    assert.equal((await call('pick_attempt', { task_id: task({}).id })).error, true);
    const r = await call('pick_attempt', { task_id: a.id });
    assert.equal(r.error, false, r.text);
    assert.deepEqual([told, b.compare!.picked], [[a.workerId], a.id]);
    assert.equal((await call('pick_attempt', { task_id: b.id })).error, true);
    assert.equal(told.length, 1);
  } finally { workers.send = send; }
});

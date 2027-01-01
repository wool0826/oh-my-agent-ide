// End-to-end flows: Where the saved state lives: state.json with what is live, and chat and finished tasks in the two
// files beside it (chat.jsonl, tasks-done.jsonl); the first start on a state saved as one file, and the way back.
// Each flow starts the built app on its own profile with fake agents and a stand-in for gh. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { flow, waitFor } from './harness.mjs';

const task = (n) => ({
  id: `T-${String(n).padStart(4, '0')}`, title: `Old task ${n}`, prompt: '', kind: 'other', repo: null, workerId: null, status: 'done', branch: null, prUrl: null,
  prState: null, summary: `Did ${n}.`, files: [], createdAt: '2026-10-01T09:00:00.000Z', updatedAt: '2026-10-01T10:00:00.000Z', finishedAt: '2026-10-01T10:00:00.000Z',
  reviewSyncedAt: null, seenCommentIds: [],
});
const said = (n, text = `message ${n}`) => ({ id: `c${n}`, ts: new Date(Date.UTC(2026, 9, 1) + n * 1000).toISOString(), kind: n % 2 ? 'dispatcher' : 'user', text });
/** A state as a build before the split saved it: everything in the one file. */
const oneFile = (tasks, chat) => JSON.stringify({ version: 1, counters: { worker: 0, task: tasks }, tasks: Array.from({ length: tasks }, (_x, i) => task(i + 1)), chat }, null, 2);

const inData = (app, name) => path.join(app.home, 'data', name);
const saved = (app) => JSON.parse(fs.readFileSync(inData(app, 'state.json'), 'utf8'));
/** The same while the app may be writing it: null when it cannot be read this moment. */
const savedNow = (app) => { try { return saved(app); } catch { return null; } };
const lines = (app, name) => fs.readFileSync(inData(app, name), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
const named = (app, start) => fs.readdirSync(path.join(app.home, 'data')).filter((n) => n.startsWith(start));

// More chat than the app holds in memory, with one old message to look for.
const LONG = oneFile(40, Array.from({ length: 2100 }, (_x, i) => said(i, i === 7 ? 'The lighthouse rule: lamps on at dusk.' : `message ${i}`)));

flow('a state saved as one file is split at the first start, and the lists, the chat and the search still have all of it', {
  own: true,
  files: { 'data/state.json': LONG },
}, async (app) => {
  let s = await app.state();
  assert.equal(s.tasks.length, 40);
  assert.deepEqual([s.tasks[0].title, s.tasks.at(-1).title], ['Old task 1', 'Old task 40']);
  assert.equal(s.chat.at(-1).text, 'message 2099');
  assert.equal(s.chat.some((c) => c.kind === 'error'), false, 'nothing went wrong, so nothing is said');
  // On disk: the file as it was is kept; state.json holds what is live; the rest is in the two files.
  assert.equal(named(app, 'state-v1-before-v2-').length, 1);
  assert.equal(fs.readFileSync(inData(app, named(app, 'state-v1-before-v2-')[0]), 'utf8'), LONG);
  const main = saved(app);
  assert.deepEqual([main.version, main.tasks.length, main.chat.length, main.sealed], [2, 0, 50, { chat: 2050, tasks: 40 }]);
  assert.equal(lines(app, 'tasks-done.jsonl').length, 40);
  assert.equal(lines(app, 'chat.jsonl').length, 2050);
  assert.ok(fs.statSync(inData(app, 'state.json')).size < LONG.length / 10, 'state.json is a fraction of what it was');
  // A page of chat older than memory holds comes from the file.
  const page = await app.evaluate(`return await window.ide.call('chat:page', 'c100', 100);`);
  assert.deepEqual([page.items.length, page.items[0].id, page.items.at(-1).id, page.more], [100, 'c0', 'c99', false]);
  // The palette finds a message that old, and the chat goes back to it.
  await app.click('#cmdk-btn');
  await app.evaluate("const q = document.querySelector('#cmdk-q'); q.value = 'lighthouse rule'; q.dispatchEvent(new Event('input', { bubbles: true })); return 1;");
  await app.until("const el = [...document.querySelectorAll('.cmdk-it')].find((x) => x.innerText.includes('lamps on at dusk')); el?.click(); return !!el;", 'the old message among the results', 20_000);
  await app.until("document.querySelector('#chat-thread')?.innerText.includes('lamps on at dusk')", 'the chat going back to the old message', 20_000);
  // New work takes the next id, and a restart finds everything again.
  await app.say('@fake task - New after the split\n@@fake result Done after the split.');
  await app.until(`const s = await window.ide.call('state'); return s.tasks.some((t) => t.id === 'T-0041' && t.status === 'done');`, 'the new task finished as T-0041');
  await app.until(`return (await window.ide.call('state')).chat.some((c) => c.kind === 'result' && c.text.includes('Done after the split.'));`, 'its result in the chat');
  // What the app finds after a restart is what it saved: wait for the new task on disk.
  await waitFor(() => savedNow(app)?.tasks.some((t) => t.id === 'T-0041' && t.status === 'done'), 'The new task was never saved');
  assert.equal(saved(app).tasks.length, 1, 'a task that just ended stays in state.json for now');
  await app.restart();
  s = await app.state();
  assert.equal(s.tasks.length, 41);
  assert.deepEqual([s.tasks[0].title, s.tasks.at(-1).title], ['Old task 1', 'New after the split']);
  assert.ok(s.chat.some((c) => c.text === 'message 2099') && s.chat.some((c) => c.text.includes('Done after the split.')));
  assert.equal(s.chat.some((c) => c.kind === 'error'), false);
  const again = await app.evaluate(`return await window.ide.call('chat:page', 'c8', 100);`);
  assert.deepEqual(again.items.map((c) => c.id), ['c0', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7']);
  assert.equal(named(app, 'state-v1-before-v2-').length, 1, 'no second migration');
});

const SHORT = oneFile(5, Array.from({ length: 150 }, (_x, i) => said(i)));

flow('started with --state-v1 the app writes the state back as one file and quits; the next start splits it again', {
  own: true,
  files: { 'data/state.json': SHORT },
}, async (app) => {
  assert.deepEqual([saved(app).version, lines(app, 'chat.jsonl').length, lines(app, 'tasks-done.jsonl').length], [2, 100, 5]);
  // Beside a running app nothing is done (the app that runs would write over it), and that app says so in its chat.
  await app.once(['--state-v1'], { beside: true });
  const refused = (c) => c.kind === 'error' && c.text.includes('--state-v1 while it was running');
  await app.until(`return (await window.ide.call('state')).chat.some(${refused});`, 'the running app saying that nothing was written back');
  assert.equal(saved(app).version, 2);
  assert.deepEqual(named(app, 'state-v2-before-v1-'), []);
  // What the way back writes is what the app saved: wait for that notice on disk.
  await waitFor(() => savedNow(app)?.chat.some(refused), 'The notice was never saved');
  // With the app closed, one file holds everything again, what was said since the split too, and the files it came from are kept.
  assert.equal(await app.once(['--state-v1']), 0);
  const back = saved(app);
  assert.deepEqual([back.version, 'sealed' in back], [1, false]);
  assert.deepEqual(back.tasks, JSON.parse(SHORT).tasks);
  assert.deepEqual(back.chat.slice(0, 150), JSON.parse(SHORT).chat);
  assert.deepEqual(back.chat.slice(150).map(refused), [true]);
  assert.deepEqual([fs.existsSync(inData(app, 'chat.jsonl')), fs.existsSync(inData(app, 'tasks-done.jsonl'))], [false, false]);
  assert.deepEqual([named(app, 'state-v2-before-v1-').length, named(app, 'chat-before-v1-').length, named(app, 'tasks-done-before-v1-').length], [1, 1, 1]);
  // A second time there is nothing to write back, and nothing is touched.
  assert.equal(await app.once(['--state-v1']), 0);
  assert.equal(named(app, 'state-v2-before-v1-').length, 1);
  // The app opened on it again splits it as at the first start.
  await app.restart();
  const s = await app.state();
  assert.deepEqual([s.tasks.length, s.chat.filter((c) => /^message \d+$/.test(c.text)).length], [5, 150]);
  assert.deepEqual(s.chat.filter((c) => c.kind === 'error').map(refused), [true], 'nothing else went wrong');
  assert.deepEqual([saved(app).version, lines(app, 'tasks-done.jsonl').length], [2, 5]);
  assert.equal(named(app, 'state-v1-before-v2-').length, 2);
});

// state.json counts three messages and two tasks in the files; chat.jsonl holds one and a cut-off line, and
// tasks-done.jsonl is gone. A backup still has one of the messages and both tasks.
const COUNTED = JSON.stringify({ version: 2, counters: { worker: 0, task: 2 }, tasks: [], chat: [said(3)], sealed: { chat: 3, tasks: 2 } }, null, 2);
const row = (x) => `${JSON.stringify(x)}\n`;

flow('a file beside state.json that lost records gets them back from a backup, and the chat says what it could not find', {
  own: true,
  files: {
    'data/state.json': COUNTED,
    'data/chat.jsonl': `${row(said(0))}{"id":"c1","ts":"2026-10-01T00:00:01.0`,
    'data/backups/chat-2026-11-20.jsonl': row(said(0)) + row(said(1)),
    'data/backups/tasks-done-2026-11-20.jsonl': row(task(1)) + row(task(2)),
  },
}, async (app) => {
  const s = await app.state();
  assert.deepEqual(s.tasks.map((t) => t.title), ['Old task 1', 'Old task 2']);
  assert.deepEqual(s.chat.filter((c) => /^message \d+$/.test(c.text)).map((c) => c.id), ['c0', 'c1', 'c3']);
  const told = s.chat.filter((c) => c.kind === 'error').map((c) => c.text);
  assert.deepEqual(told, [
    'Tasks missing from the file that keeps finished tasks (tasks-done.jsonl): 2. Put back from backups: 2; not found: 0.',
    'Messages missing from the file that keeps older chat (chat.jsonl): 2. Put back from backups: 1; not found: 1.',
  ]);
  assert.match(await app.evaluate("document.querySelector('#chat-thread').innerText"), /Put back from backups: 1; not found: 1\./);
  // The files are whole again, the damaged one is kept beside them, and state.json counts what there is.
  assert.deepEqual(lines(app, 'chat.jsonl').map((c) => c.id), ['c0', 'c1']);
  assert.deepEqual(lines(app, 'tasks-done.jsonl').map((t) => t.id), ['T-0001', 'T-0002']);
  assert.equal(named(app, 'chat-broken-').length, 1);
  assert.deepEqual(saved(app).sealed, { chat: 2, tasks: 2 });
  // It is said once. What the app finds after a restart is what it saved: wait for the two notices on disk.
  await waitFor(() => savedNow(app)?.chat.filter((c) => c.kind === 'error').length >= 2, 'The notices were never saved');
  await app.restart();
  assert.equal((await app.state()).chat.filter((c) => c.kind === 'error').length, 2);
});

// 5A: what the next start opens is what this one was left as: the window, the screen and the drafts not sent.
// T-0532: spend the old meter counted (no spendV) is recounted once from the Worker's transcripts. T-0001 held a
// session's totals, T-0002 was right, T-0003 is the fixed meter's and is never touched.
const sp = (costUsd, input, output, cacheRead, cacheWrite) => ({ costUsd, input, output, cacheRead, cacheWrite });
const spent = (n, day, spend, more = {}) => ({ ...task(n), workerId: 'W-01', createdAt: `2026-12-${day}T09:00:00.000Z`, updatedAt: `2026-12-${day}T11:00:00.000Z`, finishedAt: `2026-12-${day}T11:00:00.000Z`, spend, ...more });
const OLD_SPEND = [spent(1, 10, sp(200, 10, 1000, 4e8, 50_000)), spent(2, 11, sp(3.15, 2, 2000, 5e6, 1e5)), spent(3, 12, sp(5, 1, 100, 1e6, 1e4), { spendV: 2 })];
const workerLine = (ts, text, from = 'dispatcher') => JSON.stringify({ ts, from, text });
const used = (id, ts, u) => JSON.stringify({ type: 'assistant', timestamp: ts, message: { id, usage: u } });
const U1 = { input_tokens: 1, output_tokens: 1000, cache_read_input_tokens: 5e6, cache_creation_input_tokens: 1e5 };
const U2 = { input_tokens: 2, output_tokens: 2000, cache_read_input_tokens: 5e6, cache_creation_input_tokens: 1e5 };

flow('old spend is recounted from the transcripts once: a session\'s totals are replaced, the rest kept, and the files are copied first (T-0532)', {
  files: {
    'data/state.json': JSON.stringify({ version: 2, counters: { worker: 1, task: 3 }, tasks: [], chat: [], sealed: { chat: 0, tasks: 3 } }),
    'data/tasks-done.jsonl': OLD_SPEND.map(row).join(''),
    'data/workers/W-01.jsonl': [workerLine('2026-12-10T10:00:00Z', '[Task T-0001] A'), workerLine('2026-12-11T10:00:00Z', '[Task T-0002] B'), workerLine('2026-12-12T10:00:00Z', '[Task T-0003] C')].join('\n'),
  },
}, async (app) => {
  const projects = path.join(app.dir, 'claude', 'projects');
  const folder = path.join(projects, `${path.resolve(app.home).replace(/[^a-zA-Z0-9]/g, '-')}-worktrees-demo-W-01`);
  fs.mkdirSync(folder, { recursive: true });
  const asked = (ts, text) => JSON.stringify({ type: 'user', timestamp: ts, message: { role: 'user', content: text } });
  fs.writeFileSync(path.join(folder, 's1.jsonl'), [asked('2026-12-10T10:00:00Z', '[Task T-0001] A'), asked('2026-12-11T10:00:00Z', '[Task T-0002] B'), asked('2026-12-12T10:00:00Z', '[Task T-0003] C'), used('m1', '2026-12-10T10:05:00Z', U1), used('m1', '2026-12-10T10:05:01Z', U1), used('m2', '2026-12-10T10:30:00Z', U1), used('m3', '2026-12-11T10:05:00Z', U2), used('m4', '2026-12-12T10:05:00Z', U2)].join('\n'));
  await app.evaluate(`await window.ide.call('e2e:spendFix', ${JSON.stringify(projects)}); return 1;`);
  const byId = Object.fromEntries((await app.state()).tasks.map((t) => [t.id, t]));
  assert.deepEqual([byId['T-0001'].spendFix?.how, byId['T-0002'].spendFix?.how, byId['T-0003'].spendFix], ['fixed', 'kept', undefined]);
  assert.equal(byId['T-0001'].spend.cacheRead, 1e7);
  assert.ok(byId['T-0001'].spend.costUsd > 6 && byId['T-0001'].spend.costUsd < 6.6, String(byId['T-0001'].spend.costUsd));
  assert.equal(byId['T-0001'].spendFix.was.costUsd, 200);
  assert.deepEqual([byId['T-0002'].spend.costUsd, byId['T-0003'].spend.costUsd], [3.15, 5]);
  // The files as they were are kept beside the state, and the new counts reach tasks-done.jsonl.
  const copies = named(app, 'spend-before-T-0532-');
  assert.equal(copies.length, 1);
  const kept = fs.readFileSync(path.join(app.home, 'data', copies[0], 'tasks-done.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(kept.find((t) => t.id === 'T-0001').spend.costUsd, 200);
  await waitFor(() => lines(app, 'tasks-done.jsonl').filter((t) => t.id === 'T-0001').at(-1)?.spendFix?.how === 'fixed', 'The recount never reached tasks-done.jsonl');
  // Once: a second run finds nothing to look at, and copies nothing.
  await app.evaluate(`await window.ide.call('e2e:spendFix', ${JSON.stringify(projects)}); return 1;`);
  assert.equal(named(app, 'spend-before-T-0532-').length, 1);
});

flow('the next start opens the window where it was, maximized, on the last screen, with the drafts not sent', { place: 'own' }, async (app) => {
  await app.say('@fake task - Keep a draft\n@@fake result Kept.');
  const s = await app.until("const s = await window.ide.call('state'); return s.tasks.some((x) => x.title === 'Keep a draft' && x.status === 'done') && s;", 'the task done');
  const wid = s.workers[0].id;
  const type = (sel, text) => app.evaluate(`const el = document.querySelector('${sel}'); el.value = ${JSON.stringify(text)}; el.dispatchEvent(new Event('input', { bubbles: true })); return 1;`);
  await type('#chat-input', 'For the Dispatcher, later');
  await app.click('button[data-v="worker"]');
  await app.until(`!!document.querySelector('#wk-list [data-action="select-worker"][data-id="${wid}"]')`, 'the Worker in the list');
  await app.click(`#wk-list [data-action="select-worker"][data-id="${wid}"]`);
  await app.until("document.querySelector('#ws-input')?.offsetParent !== null", "the Worker's composer");
  await type('#ws-input', 'For the Worker, later');
  // The test window starts hidden: shown, moved and maximized as a user would.
  const at = { x: 60, y: 40, width: 860, height: 640 };
  // A screen scaled to 150% rounds the size by a few pixels when the window is made or moved.
  const near = (b, what) => assert.ok(Object.keys(at).every((k) => Math.abs(b[k] - at[k]) <= 4), `${what}: ${JSON.stringify(b)}`);
  await app.evaluate(`await window.ide.call('e2e:window', { show: true, bounds: ${JSON.stringify(at)} }); await window.ide.call('e2e:window', { maximize: true }); return 1;`);
  const kept = () => savedNow(app)?.session;
  await waitFor(() => { const k = kept(); return k?.window?.maximized && k.screen?.wSel === wid && k.drafts?.[wid]?.text === 'For the Worker, later' && k.drafts?.dispatcher?.text === 'For the Dispatcher, later'; }, 'The session was never saved');
  const first = kept().window.bounds;
  near(first, 'the saved bounds');
  await app.restart();
  await app.until(`document.querySelector('#views button[aria-selected="true"]')?.dataset.v === 'worker' && document.querySelector('#ws-input').value === 'For the Worker, later'`, "the Worker's conversation with its draft");
  const win = await app.until("const w = await window.ide.call('e2e:window', { show: true }); return w?.maximized && w;", 'the window maximized once shown');
  near(win.bounds, 'the bounds at the next start');
  // Opened and maximized again, it keeps the same bounds: it does not grow by the rounding at each start.
  await waitFor(() => kept()?.window?.maximized && JSON.stringify(kept().window.bounds) === JSON.stringify(first), `The bounds changed: ${JSON.stringify(kept()?.window)}`);
  await app.click('button[data-v="chat"]');
  await app.until("document.querySelector('#chat-input').value === 'For the Dispatcher, later'", "the Dispatcher's draft");
});

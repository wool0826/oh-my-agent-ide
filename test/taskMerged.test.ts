import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Notification } from 'electron';
import { closedNews, commitTold, madeSince, mergeEvent, mergeNews } from '../src/shared/taskMerged';
import { eventContext, matchesEvent } from '../src/shared/automations';
import { outbox } from '../src/main/remote/bridge';
import { store } from '../src/main/store';
import { tellSettled } from '../src/main/taskMerged';
import type { RemoteNews } from '../src/shared/remoteNotice';
import type { Task } from '../src/shared/types';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-taskmerged-'));
process.on('exit', () => { try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }); } catch { /* the OS temp cleanup takes it */ } });
process.env.OMA_DATA_DIR = tmp;
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({ home: path.join(tmp, 'home'), language: 'en', notifications: false, notifyDone: true, accounts: [] }));

const repo = { name: 'demo', defaultBranch: 'main' };
const url = 'https://github.com/o/demo/pull/7';
const x = { id: 'T-1', title: 'Add tax', workerId: 'W-1', repo: 'demo', prUrl: null, branch: 'agent/t-1' };
const commit = 'abcdef0123456789';

test('taskMerged: a merged PR is told as its PR, naming the other tasks on it', () => {
  const n = mergeNews([{ ...x, prUrl: url }, { ...x, id: 'T-2' }], { by: 'pr' }, repo);
  assert.deepEqual([n.text.key, n.notice, n.ev.k, n.ev.pr], ['ev.prMerged', 'noti.merged', 'merged', 7]);
  assert.equal(n.note, 'T-1 "Add tax" PR merged (also recorded by T-2); branch cleaned up');
  assert.deepEqual(n.remote, { type: 'pr', task: 'T-1', title: 'Add tax', merged: true, prUrl: url });
});

test('taskMerged: a local merge names the branch it went into and who merged it, and no PR', () => {
  const queue = mergeNews([x], { by: 'queue', commit }, repo);
  assert.deepEqual([queue.text, queue.notice, queue.ev.k], [{ key: 'ev.localMerged', vars: { title: 'Add tax', base: 'main' } }, 'noti.localMerged', 'merged']);
  assert.equal(queue.note, 'T-1 "Add tax" was squash-merged into main of demo by the merge queue (abcdef01).');
  assert.equal(mergeNews([x, { ...x, id: 'T-2' }], { by: 'hand', commit }, repo).note, 'T-1 "Add tax" (also recorded by T-2) was merged into main of demo by hand (abcdef01).');
});

test('taskMerged: a PR closed without a merge says so', () => {
  const n = closedNews([{ ...x, prUrl: url }]);
  assert.deepEqual([n.text.key, n.notice, n.ev.k, n.remote.type === 'pr' && n.remote.merged], ['ev.prClosed', 'noti.closed', 'closed', false]);
  assert.equal(n.note, 'T-1 "Add tax" PR closed without merging; branch cleaned up');
});

test('taskMerged: an automation hears of both kinds of merge, with the PR or the branch and its commit', () => {
  const pr = mergeEvent({ ...x, prUrl: url }, { by: 'pr' }, repo);
  assert.deepEqual([pr.kind, pr.repo, pr.id, pr.branch], ['merged', 'demo', url, 'main']);
  assert.equal(eventContext(pr), `PR ${url} ("Add tax") was merged (repository demo, branch main).`);
  assert.equal(eventContext(mergeEvent(x, { by: 'hand', commit }, repo)), 'Branch agent/t-1 ("Add tax") was merged without a PR as commit abcdef01 (repository demo, branch main).');
});

test('taskMerged: a merge in a repository taken out of the app still names it, for the automations of that repository', () => {
  const ev = mergeEvent({ ...x, prUrl: url }, { by: 'pr' }, null);
  assert.deepEqual([ev.repo, ev.branch], ['demo', undefined]);
  assert.equal(matchesEvent({ kind: 'merged', repo: 'demo' }, ev), true);
});

test('taskMerged: a merge made before the app told of local merges is no news; one in the same second or later is', () => {
  const from = '2026-12-25T10:00:00.900Z';
  assert.equal(madeSince('2026-12-25T09:59:59Z', from), false);
  assert.equal(madeSince('2026-12-25T10:00:00Z', from), true);
  assert.equal(madeSince('2026-12-25T19:00:01+09:00', from), true);
  // A time that is not known, on either side, is no news.
  assert.deepEqual([madeSince(null, from), madeSince('2026-12-25T10:00:00Z', undefined)], [false, false]);
});

test('taskMerged: a commit another task of the repository has as its merge was told before', () => {
  const tasks = [{ id: 'T-1', repo: 'demo', mergeCommit: commit }, { id: 'T-2', repo: 'demo', mergeCommit: commit }, { id: 'T-3', repo: 'web', mergeCommit: 'ffff' }];
  assert.equal(commitTold(tasks, [tasks[0]], commit), true);
  assert.equal(commitTold(tasks, tasks.slice(0, 2), commit), false);
  assert.equal(commitTold(tasks, [{ id: 'T-9', repo: 'demo' }], 'ffff'), false);
});

test('taskMerged: a local merge reaches the chat, the Dispatcher, the desktop and the phone, once each', () => {
  const shown: string[] = [];
  const phone: RemoteNews[] = [];
  Object.assign(Notification, { isSupported: () => true });
  Object.assign(Notification.prototype, { on() { return this; }, show() { shown.push('shown'); } });
  outbox.tell = (n) => { phone.push(n); return true; };
  store.load();
  const task = { ...x, workerId: null, repo: 'demo' } as unknown as Task;
  tellSettled([task], mergeNews([task], { by: 'queue', commit }, repo));
  assert.equal(shown.length, 1);
  assert.deepEqual(phone.map((n) => n.type), ['pr']);
  assert.deepEqual(store.data.chat.map((c) => c.text), ['Add tax: merged into main']);
  assert.equal(store.data.pendingUpdates.length, 1);
});

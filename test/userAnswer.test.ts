import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { answerInWords } from '../src/main/ipc/decisions';
import { dispatcher } from '../src/main/agents/dispatcher';
import { shell } from '../src/main/shell';
import { store } from '../src/main/store';
import type { Decision, MergeQueueEntry, ShellScript, Task } from '../src/shared/types';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-userAnswer-'));
process.env.OMA_DATA_DIR = tmp;
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({ home: path.join(tmp, 'home'), language: 'en', notifications: false, accounts: [] }));

const now = new Date().toISOString();
let n = 0;

/** Answers a new card, its first option marked, with `words`; what the Dispatcher heard and which scripts ran. */
function yes(over: Partial<Decision>, words: string) {
  const d: Decision = {
    id: `d${++n}`, source: 'dispatcher', workerId: null, taskId: null, title: 'Do it?', detail: '', code: null, options: [{ label: 'Yes' }, { label: 'No' }],
    questionKey: null, status: 'pending', answer: null, createdAt: now, answeredAt: null, pick: 'Yes', ...over,
  };
  store.data.decisions.push(d);
  const heard: string[] = [];
  const ran: string[] = [];
  const own = { heard: dispatcher.decisionAnswered, run: shell.run };
  dispatcher.decisionAnswered = (_q, a) => { heard.push(a); };
  shell.run = ((cmd: string) => { ran.push(cmd); return 'c1'; }) as typeof shell.run;
  try { answerInWords(d.id, words); } finally { dispatcher.decisionAnswered = own.heard; shell.run = own.run; }
  assert.equal(d.status, 'answered');
  return { heard, ran };
}

test('user answer: a saved script runs on a bare yes, and waits for the Dispatcher when words came with it (T-0682)', () => {
  store.data.scripts = [{ id: 's1', name: 'deploy', cmd: 'echo deploy', repo: '' } as unknown as ShellScript];
  const script = { id: 's1', name: 'deploy', cmd: 'echo deploy', repo: '' } as unknown as Decision['script'];
  assert.deepEqual(yes({ script }, '').ran, ['echo deploy']);
  const r = yes({ script }, 'but after lunch');
  assert.deepEqual(r.ran, []);
  assert.match(r.heard[0], /^Yes \(not done yet: .*\)\nThe user's own words: but after lunch$/);
});

test('user answer: an app update waits for the Dispatcher when words came with the yes (T-0682)', () => {
  const appUpdate = { version: '9.9.9' } as unknown as Decision['appUpdate'];
  assert.doesNotMatch(yes({ appUpdate }, '').heard[0], /not done yet/);
  assert.match(yes({ appUpdate }, 'tonight').heard[0], /^Yes \(not done yet: .*\)\nThe user's own words: tonight$/);
});

test('user answer: a held PR stays out of the queue when words came with the yes, and the Dispatcher hears how it goes back (T-0682)', () => {
  const prUrl = 'https://github.com/o/r/pull/7';
  store.data.tasks.push({ id: 'T-7', title: 'Seven', prUrl, prState: 'OPEN' } as Task);
  store.data.mergeQueue = [{ taskId: 'T-7', prUrl, phase: 'waiting', since: now, left: { why: 'visualError', at: now } } as unknown as MergeQueueEntry];
  const r = yes({ mergeHold: { taskId: 'T-7', prUrl } }, 'and name it in the notes');
  assert.equal(store.data.mergeQueue[0].left?.why, 'visualError');
  assert.match(r.heard[0], /^Yes \(not done yet: .*its row in the Workers view.*\)\nThe user's own words: and name it in the notes$/);
});

import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dispatcher } from '../src/main/agents/dispatcher';
import { sessionEvents } from '../src/main/agents/dispatcher/session';
import { store } from '../src/main/store';
import type { AutoRun } from '../src/shared/autoRuns';
import type { LoopAuto, Repo } from '../src/shared/types';
import { freshLoop, loopTask } from './loopFixtures';

// What the Dispatcher's own turns do to a loop (T-0686): how a step's turn ends, and whose its cards are.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-loop-turns-'));
process.on('exit', () => { try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }); } catch { /* the OS temp cleanup takes it */ } });
process.env.OMA_DATA_DIR = tmp;
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({ home: path.join(tmp, 'home'), language: 'en', notifications: false }));
store.load();

const ev = sessionEvents(dispatcher);
const RUN: AutoRun = { id: 'loop-a', title: 'Improve it', run: 'c1', at: '09:00', loop: true };
const end = (isError: boolean) => ev.onTurnEnd!({ text: '', isError, internal: false, queued: false });
let a: LoopAuto;

beforeEach(() => {
  dispatcher.runs.clear();
  Object.assign(dispatcher, { cutOff: false, stopping: false, held: [], botRuns: [] });
  a = freshLoop();
  a.loop.turn = 'sent';
  Object.assign(store.data, { automations: [a], tasks: [], decisions: [], chat: [], pendingUpdates: [], repos: [{ name: 'demo', url: '', path: tmp, description: '', defaultBranch: 'main', addedAt: '' } as Repo] });
});

test('loop turns: a step whose turn ended in an error is due again, not done', () => {
  dispatcher.runs.start(RUN);
  end(true);
  assert.deepEqual([a.loop.turn, a.loop.tries, a.loop.state], ['due', 1, 'running']);
  dispatcher.runs.start(RUN);
  a.loop.turn = 'sent';
  end(false);
  assert.deepEqual([a.loop.turn, a.loop.tries], ['done', 0]);
});

test('loop turns: a step\'s turn the user stopped pauses the loop with its running tasks', () => {
  store.data.tasks = [loopTask('T-1')];
  dispatcher.runs.start(RUN);
  Object.assign(dispatcher, { stopping: true });
  end(true);
  ev.onStatus!('idle', '');
  assert.deepEqual([a.loop.state, a.loop.turn, a.loop.paused], ['paused', 'due', ['T-1']]);
});

test('loop turns: a turn a usage limit cut off does not go on when its loop was stopped meanwhile', () => {
  dispatcher.runs.start(RUN);
  dispatcher.runs.park();
  dispatcher.cutOff = true;
  a.loop.state = 'ended';
  dispatcher.retryHeld();
  assert.equal(dispatcher.loopPending('loop-a'), false);
  assert.equal(dispatcher.cutOff, false);
});

test('loop turns: a card on a loop\'s mock-up is the loop\'s and only the user\'s, in any turn and however it is named', () => {
  const page = 'https://claude.ai/artifact/abc';
  store.data.tasks = [loopTask('T-1', { kind: 'other', status: 'done', links: [page] } as never)];
  const refs = [{ link: `${page}#a`, option: 'A' }, { link: `${page}#b`, option: 'B' }];
  const byRef = dispatcher.postDecision({ question: 'Which look?', options: ['A', 'B'], refs, needs_user: false });
  const byId = dispatcher.postDecision({ question: 'Which one?', options: ['A', 'B'], mockup_task_id: 't-1', needs_user: false });
  for (const card of [byRef, byId]) assert.equal(card.userOnly, true);
  assert.deepEqual(a.loop.cards.map((c) => c.id), [byRef.id, byId.id]);
  const other = dispatcher.postDecision({ question: 'Lunch?', options: ['A', 'B'], needs_user: false });
  assert.equal(other.userOnly, false);
  assert.equal(a.loop.cards.length, 2);
});

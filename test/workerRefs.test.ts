import test from 'node:test';
import assert from 'node:assert/strict';
import { answerContexts, answerTask, linkWorkerIds, refNote, type AnswerItem } from '../src/shared/workerRefs';

const chip = (html: string) => linkWorkerIds(html, (id) => (id === 'W-99' ? null : `[${id}]`));

test('workerRefs: a Worker in running text becomes a button, one the app does not know stays text', () => {
  assert.equal(chip('<b>W-04</b> and W-99, W-05.'), '<b>[W-04]</b> and W-99, <span class="ref-k">[W-05].</span>');
});

test('workerRefs: one piece with the bracket before it and the Korean particle after it (T-0851)', () => {
  assert.equal(chip('W-04가 하고 있어요'), '<span class="ref-k">[W-04]가</span> 하고 있어요');
  assert.equal(chip('점검(W-04)은'), '점검<span class="ref-k">([W-04])은</span>');
});

test('workerRefs: text in code, quotes, links and chips stays text', () => {
  for (const x of ['<code>W-04</code>', '<pre>W-04</pre>', '<a href="x">W-04</a>', '<blockquote>a <b>W-04</b></blockquote>', '<span data-tref>W-04</span>']) assert.equal(chip(x), x);
});

test('workerRefs: part of a path, a branch or a longer name is not a Worker', () => {
  for (const x of ['worktrees/W-04', 'W-04/src', 'agent-W-04', 'W-04-old', 'XW-04']) assert.equal(chip(x), x.replace(/^W-04\//, '[W-04]/'));
});

let n = 0;
const at = (h: number) => new Date(Date.UTC(2026, 0, 1, h)).toISOString();
const item = (kind: string, h: number, text = '', more: Partial<AnswerItem> = {}): AnswerItem => ({ id: `c${++n}`, kind, ts: at(h), text, ...more });
const hand = (h: number, ref: string) => item('event', h, '', { sub: 'handout', ref });
const own = [{ id: 'T-0001', createdAt: at(1), startedAt: at(1) }, { id: 'T-0002', createdAt: at(10), startedAt: at(10) }];
const task = (c: AnswerItem, items: AnswerItem[], of = own) => answerTask(c, answerContexts(items).get(c.id), of);

test('workerRefs: an answer is about the task handed out in its turn, before or after it', () => {
  const [u1, h1, a1, u2, a2, h2] = [item('user', 1), hand(1, 'T-0001'), item('dispatcher', 2, 'W-04 does it'), item('user', 10), item('dispatcher', 9, 'W-04 next'), hand(10, 'T-0002')];
  const all = [u1, h1, a1, u2, a2, h2];
  assert.equal(task(a1, all), 'T-0001');
  assert.equal(task(a2, all), 'T-0002');
});

test('workerRefs: a hand-out after a decision answer is another turn\'s', () => {
  const [h1, a, d, h2] = [hand(1, 'T-0001'), item('dispatcher', 2, 'W-04 does it'), item('decision', 3), hand(10, 'T-0002')];
  assert.equal(task(a, [h1, a, d, h2]), 'T-0001');
});

test('workerRefs: the task an answer names comes first', () => {
  const [h, a] = [hand(10, 'T-0002'), item('dispatcher', 11, 'T-0001 of W-04 is done')];
  assert.equal(task(a, [h, a]), 'T-0001');
});

test('workerRefs: an answer to a report is about that report\'s task', () => {
  const r = item('result', 12, '', { ref: 'T-0001' });
  const a = item('dispatcher', 12, 'W-04 finished', { replyTo: r.id });
  assert.equal(task(a, [r, a]), 'T-0001');
});

test('workerRefs: the next task, handed out after an answer to a report, is not what the answer is about', () => {
  const r = item('result', 12, '', { ref: 'T-0001' });
  const a = item('dispatcher', 12, 'W-04 finished', { replyTo: r.id });
  assert.equal(task(a, [r, a, hand(13, 'T-0002')]), 'T-0001');
});

test('workerRefs: otherwise the task the Worker was on when it was said, never a later one', () => {
  const a = item('dispatcher', 5, 'W-04 is on it');
  const late = item('dispatcher', 11, 'W-04 is on it');
  const early = item('dispatcher', 0, 'W-04 is free');
  assert.equal(task(a, [a]), 'T-0001');
  assert.equal(task(late, [late]), 'T-0002');
  assert.equal(task(early, [early]), null);
});

test('workerRefs: a task that waits and has not started is not what the Worker was on', () => {
  const a = item('dispatcher', 11, 'W-04 is on it');
  assert.equal(task(a, [a], [own[0], { ...own[1], startedAt: null as never }]), 'T-0001');
});

test('workerRefs: steps beside a running task, a start time beside a waiting one, nothing once it is over', () => {
  const steps = [{ title: 'a', doneAt: at(1) }, { title: 'b', doneAt: null }];
  assert.deepEqual(refNote('run', { steps }), { step: '1/2' });
  assert.deepEqual(refNote('queued', { steps, startAt: at(4) } as never), { at: at(4) });
  assert.equal(refNote('queued', { steps }), null);
  assert.equal(refNote('done', { steps }), null);
  assert.equal(refNote('failed', { steps }), null);
});

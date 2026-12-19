import test from 'node:test';
import assert from 'node:assert/strict';
import { linkTaskIds, refJump, refState, taskIds } from '../src/shared/taskRefs';
import { mdHtml } from '../src/shared/markdown';

const known = new Set(['T-0482', 'T-0100']);
const chip = (id: string) => (known.has(id) ? `<span class="tref" data-tref>${id}</span>` : null);

test('taskRefs: a known id in text becomes a chip, an unknown one stays text', () => {
  assert.equal(linkTaskIds('starts after T-0482 and T-0999', chip), 'starts after <span class="tref" data-tref>T-0482</span> and T-0999');
});

test('taskRefs: ids inside code, pre, links and buttons stay as they are', () => {
  const html = '<code>T-0482</code><pre>T-0482</pre><a data-href="x">T-0482</a><button>T-0482 x</button>';
  assert.equal(linkTaskIds(html, chip), html);
});

test('taskRefs: an id in an attribute or a URL is never linked', () => {
  const html = '<a tabindex="0" data-href="https://x.test/T-0482">https://x.test/T-0482</a><span data-tip="T-0482">y</span>';
  assert.equal(linkTaskIds(html, chip), html);
});

test('taskRefs: an id inside a path, a branch or a longer word is not one', () => {
  for (const s of ['agent/T-0482', 'docs/T-0482-fold.md', 'XT-0482', 'T-0482-x', 'T-04821x', '#T-0482']) assert.equal(linkTaskIds(s, chip), s, s);
});

test('taskRefs: an id next to punctuation or a Korean particle is linked', () => {
  assert.equal(linkTaskIds('(T-0482), T-0100의', chip), '(<span class="tref" data-tref>T-0482</span>), <span class="tref" data-tref>T-0100</span>의');
});

test('taskRefs: a second pass changes nothing', () => {
  const once = linkTaskIds('after T-0482', chip);
  assert.equal(linkTaskIds(once, chip), once);
});

test('taskRefs: text after a closed code span and line breaks is linked again', () => {
  assert.equal(linkTaskIds('<code>T-0482</code><br>T-0482', chip), '<code>T-0482</code><br><span class="tref" data-tref>T-0482</span>');
});

test('taskRefs: chat markdown links ids in prose but not in a code block, a code span or a link', () => {
  const out = linkTaskIds(mdHtml('See T-0482 and `T-0100`.\n\n```\nT-0482\n```\n\n[T-0100](https://x.test/T-0100)'), chip);
  assert.equal(out.match(/class="tref"/g)?.length, 1);
  assert.match(out, /<code>T-0100<\/code>/);
  assert.match(out, /<pre>T-0482<\/pre>/);
});

test('taskRefs: taskIds lists each id once, in order', () => {
  assert.deepEqual(taskIds('T-0482 after T-0100, again T-0482; agent/T-0300'), ['T-0482', 'T-0100']);
});

test('taskRefs: the state reads held, merged and review apart from the task status', () => {
  assert.equal(refState({ status: 'queued', prState: null, held: true }), 'held');
  assert.equal(refState({ status: 'blocked', prState: null }), 'blocked');
  assert.equal(refState({ status: 'waiting', prState: null }), 'running');
  assert.equal(refState({ status: 'pr_open', prState: 'OPEN' }), 'review');
  assert.equal(refState({ status: 'pr_open', prState: 'MERGED' }), 'merged');
  assert.equal(refState({ status: 'done', prState: null, mergedAt: '2026-12-01T00:00:00Z' }), 'merged');
  assert.equal(refState({ status: 'done', prState: null }), 'done');
  assert.equal(refState({ status: 'failed', prState: null }), 'failed');
  assert.equal(refState({ status: 'cancelled', prState: null }), 'cancelled');
});

test('taskRefs: a press goes to the Worker, or to the waiting card of a task with none', () => {
  assert.deepEqual(refJump({ id: 'T-1', status: 'queued', prState: null, workerId: null }), { to: 'queued', id: 'T-1' });
  assert.deepEqual(refJump({ id: 'T-1', status: 'blocked', prState: null, workerId: 'W-2' }), { to: 'worker', id: 'W-2' });
  assert.deepEqual(refJump({ id: 'T-1', status: 'running', prState: null, workerId: 'W-2' }), { to: 'worker', id: 'W-2' });
  assert.deepEqual(refJump({ id: 'T-1', status: 'done', prState: null, workerId: 'W-2' }), { to: 'worker', id: 'W-2' });
  assert.equal(refJump({ id: 'T-1', status: 'cancelled', prState: null, workerId: null }), null);
});

test('taskRefs: an element left open does not end a code span early or keep skipping after it', () => {
  assert.equal(linkTaskIds('<ul><li>a<code>T-0482</li></code> T-0100</ul>', chip), '<ul><li>a<code>T-0482</li></code> <span class="tref" data-tref>T-0100</span></ul>');
  assert.equal(linkTaskIds('<p><li>x</p><code>T-0482</code></p>', chip), '<p><li>x</p><code>T-0482</code></p>');
});

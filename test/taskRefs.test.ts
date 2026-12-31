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

test('taskRefs: a kept chip is one piece with the brackets, marks and particle around it (T-0851)', () => {
  const c = chip('T-0482');
  const kept = (s: string) => linkTaskIds(s, chip, true);
  assert.equal(kept('마무리(T-0482)가 끝나면'), `마무리<span class="ref-k">(${c})가</span> 끝나면`);
  assert.equal(kept('(&quot;T-0482&quot;), 다음'), `<span class="ref-k">(&quot;${c}&quot;),</span> 다음`);
  assert.equal(kept('(T-0482)(T-0100)'), `<span class="ref-k">(${c})</span><span class="ref-k">(${chip('T-0100')})</span>`);
  assert.equal(kept('after T-0482 it'), `after ${c} it`, 'nothing around it, no piece');
  assert.equal(kept('(T-0999)가, agent/T-0482)'), '(T-0999)가, agent/T-0482)', 'no chip, no piece');
  // Letters without a space between them may still break after the particle's room.
  assert.equal(kept('T-0482가나다라마바사'), `<span class="ref-k">${c}가나다라마</span>바사`);
  // So may a long row of marks.
  assert.equal(kept(`T-0482${'!'.repeat(12)}`), `<span class="ref-k">${c}${'!'.repeat(8)}</span>${'!'.repeat(4)}`);
});

test('taskRefs: a second pass changes nothing', () => {
  for (const [text, keep] of [['after T-0482', false], ['(T-0482)가', true]] as const) {
    const once = linkTaskIds(text, chip, keep);
    assert.equal(linkTaskIds(once, chip, keep), once);
  }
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

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { againStart, blockText, editStart, newStart, startCardBlock, stepLines, untilText } from '../src/shared/loopStart';
import type { LoopOn } from '../src/shared/loops';
import type { LoopStart } from '../src/shared/types';

const NOW = new Date(2026, 11, 27, 10, 0).getTime();
const start = (o: Partial<LoopStart> = {}): LoopStart => ({ title: 'Improve it', repo: 'demo', steps: ['Propose', 'Build'], limits: {}, ...o });
const on: LoopOn = { id: 'loop-1', title: 'Other', repo: 'demo', state: 'running' };
const say = (k: string, v?: Record<string, string | number>) => [k, ...Object.values(v ?? {})].join(' ');

test('loop start card: no limit is filled in, and Start is blocked until one is set', () => {
  const s = newStart({ repo: 'demo', steps: ['Propose'], limits: {} });
  assert.deepEqual(s.limits, {});
  assert.deepEqual(startCardBlock(s, [], NOW), { why: 'limit' });
  for (const e of [{ rounds: 3 }, { usd: 50 }, { until: '18:00' }]) assert.equal(startCardBlock(editStart(s, e, NOW), [], NOW), null);
});

test('loop start card: taking the last limit off blocks Start again', () => {
  const s = editStart(start({ limits: { rounds: 3 } }), { rounds: 0 }, NOW);
  assert.deepEqual(s.limits, {});
  assert.equal(startCardBlock(s, [], NOW)?.why, 'limit');
});

test('loop start card: an end time that cannot be read is kept as typed and blocks Start, other limits or not', () => {
  const s = editStart(start({ limits: { rounds: 3 } }), { until: 'later' }, NOW);
  assert.equal(s.bad, 'later');
  assert.equal(untilText(s, NOW), 'later');
  assert.deepEqual(startCardBlock(s, [], NOW), { why: 'time' });
  const mended = editStart(s, { until: '' }, NOW);
  assert.equal(mended.bad, undefined);
  assert.equal(startCardBlock(mended, [], NOW), null);
});

test('loop start card: an end time that passed while the card waited blocks Start', () => {
  const s = editStart(start(), { until: '18:00' }, NOW);
  assert.equal(untilText(s, NOW), '18:00');
  assert.equal(startCardBlock(s, [], NOW + 24 * 3600_000)?.why, 'past');
});

test('loop start card: a repository with a loop that is not over blocks Start, and says which', () => {
  const s = start({ limits: { rounds: 3 } });
  const no = startCardBlock(s, [on], NOW)!;
  assert.equal(no.why, 'busy');
  assert.match(blockText(say as never, no), /demo Other/);
  assert.equal(startCardBlock(s, [{ ...on, state: 'ended' }], NOW), null);
  assert.equal(startCardBlock(editStart(s, { repo: 'other' }, NOW), [on], NOW), null);
});

test('loop start card: asked for again, limits named now go over the ones on the card and the rest stay', () => {
  const s = againStart(start({ limits: { rounds: 3, usd: 20 } }), { repo: 'demo', steps: ['Build'], limits: { usd: 50 } });
  assert.deepEqual(s.limits, { rounds: 3, usd: 50 });
  assert.deepEqual(s.steps, ['Build']);
  assert.equal(s.title, 'Improve it');
  assert.equal(s.rev, 1);
});

test('loop start card: the steps are numbered where the card is not drawn', () => {
  assert.equal(stepLines(['Propose', 'Build']), '1. Propose\n2. Build');
});

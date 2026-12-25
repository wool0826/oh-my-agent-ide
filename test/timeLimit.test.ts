import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withLimit } from '../src/shared/timeLimit';

const never = () => new Promise<string>(() => {});

test('timeLimit: an answer in time is passed on, and an error too', async () => {
  assert.equal(await withLimit(1000, undefined, async () => 'yes', () => assert.fail('not late')), 'yes');
  await assert.rejects(withLimit(1000, undefined, async () => { throw new Error('no'); }), /no/);
});

test('timeLimit: past the limit the wait ends with null and the call is told to stop, though it never answers', async () => {
  let told: AbortController | null = null;
  let late = 0;
  assert.equal(await withLimit(10, undefined, (abort) => { told = abort; return never(); }, () => { late += 1; }), null);
  assert.equal(late, 1);
  assert.equal(told!.signal.aborted, true);
});

test('timeLimit: the wait ends with the signal, and does not start after it', async () => {
  const stop = new AbortController();
  let runs = 0;
  const wait = withLimit(60_000, stop.signal, () => { runs += 1; return never(); });
  stop.abort();
  assert.equal(await wait, null);
  assert.equal(await withLimit(60_000, stop.signal, () => { runs += 1; return never(); }), null);
  assert.equal(runs, 1);
});

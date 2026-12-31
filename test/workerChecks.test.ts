import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checksLine, queueRuns } from '../src/shared/workerChecks';
import { conflictBody, ownChecks } from '../src/shared/prMerge';

const scripts = { typecheck: 'tsc', lint: 'eslint .', test: 'node --test', build: 'node build.mjs', 'e2e:affected': 'node e2e.mjs', 'e2e:visual': 'node visual.mjs' };
const runs = (s: Record<string, unknown> | null, more: { buildOnly?: boolean; local?: boolean } = {}) => queueRuns(s, { buildOnly: !!more.buildOnly, local: !!more.local });

test('workerChecks: with tests in the queue the Worker runs the quick checks and the related tests only', () => {
  const q = runs(scripts), line = checksLine(q);
  assert.equal(q.by, 'queue');
  assert.match(line, /run only typecheck, lint and the tests related to your change before request_merge/);
  assert.match(line, /Do not run the full tests, the build, the full e2e yourself: the merge queue runs `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run e2e:affected`, `npm run e2e:visual` once/);
  assert.match(line, /a check of the repository that is not in it \(a build, an e2e run\) is yours to run/);
});

test('workerChecks: only what the queue does run is taken from the Worker', () => {
  const line = checksLine(runs({ test: 'node --test', e2e: 'node e2e.mjs' }));
  assert.match(line, /Do not run the full tests yourself: the merge queue runs `npm test` once/);
  assert.doesNotMatch(line, /the build yourself|, the full e2e/);
});

test('workerChecks: a task that does not merge has no queue run after it, so it runs the full ones itself', () => {
  for (const q of [runs(scripts), runs(scripts, { buildOnly: true })]) assert.match(checksLine(q), /does not say to merge, no queue run follows your work: run the repository's full tests and build once yourself/);
});

test('workerChecks: while the queue is build only, the line says that no tests run at the merge', () => {
  const q = runs(scripts, { buildOnly: true }), line = checksLine(q);
  assert.deepEqual([q.by, q.cmds], ['build', ['npm run typecheck', 'npm run lint', 'npm run build']]);
  assert.match(line, /npm test, the e2e files and the screen comparison are NOT run at the merge/);
  assert.doesNotMatch(line, /Do not run the full tests/);
});

test('workerChecks: a repository without tests the queue can run is checked in full by its Worker', () => {
  assert.match(checksLine(runs(null)), /it runs nothing\), so nobody checks your work after you.*run every check the repository has/);
  const q = runs({ build: 'gradle build', test: 'echo "Error: no test specified" && exit 1' });
  assert.equal(q.by, 'worker');
  assert.match(checksLine(q), /it runs only `npm run build`/);
  assert.equal(runs({ build: 'x' }, { buildOnly: true }).by, 'worker', 'build only changes nothing there');
});

test('workerChecks: a local-only branch gets no screen comparison, so the line does not promise one', () => {
  assert.ok(!runs(scripts, { local: true }).cmds.includes('npm run e2e:visual'));
});

test('workerChecks: what the queue sends back names the same checks', () => {
  assert.match(ownChecks('queue'), /^typecheck, lint and the tests related to the change/);
  assert.match(ownChecks('build'), /no tests are run at the merge now/);
  assert.match(ownChecks('worker'), /full tests and build/);
  assert.doesNotMatch(conflictBody('main'), /does not say to merge/);
  // A PR whose merge nobody asked for yet: the queue may never see it.
  assert.match(conflictBody('main', false, 'queue', false), /or the full tests and build when your task does not say to merge, commit the merge, and push/);
});

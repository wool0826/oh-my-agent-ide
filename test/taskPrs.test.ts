import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reportLinks } from '../src/shared/linkify';
import { EXTRA_MISSES_MAX, extraPrs, extrasToAsk, keepPrStates, linkedPrs, nextMisses, notChips, prBase, taskPrs, type PrTask } from '../src/shared/taskPrs';

const G = 'https://github.com/o/r/pull/';
const REPOS = [{ url: 'https://github.com/o/r', local: false }];
const task = (id: string, o: Partial<PrTask> = {}): PrTask => ({ id, prUrl: null, prState: null, summary: null, links: [], ...o });

test('taskPrs: a PR URL loses what follows its number', () => {
  assert.equal(prBase(`${G}7/files#diff`), `${G}7`);
  assert.equal(prBase('https://example.com/a'), null);
});

test('taskPrs: the other PRs a report names, once each, without its own', () => {
  const x = task('T-1', { prUrl: `${G}7`, summary: `Done. ${G}7 and ${G}8, again ${G}8/files`, links: [`${G}9`, 'https://claude.ai/artifact/abc'] });
  assert.deepEqual(linkedPrs(x), [`${G}8`, `${G}9`]);
});

test('taskPrs: open first, then merged, then closed, then unknown; its own first among equals', () => {
  const x = task('T-1', { prUrl: `${G}7`, prState: 'MERGED', links: [`${G}8`, `${G}9`, `${G}10`, `${G}11`], prStates: { [`${G}8`]: 'CLOSED', [`${G}9`]: 'MERGED' } });
  const other = task('T-2', { prUrl: `${G}10`, prState: 'OPEN' });
  const list = taskPrs(x, [x, other], REPOS);
  assert.deepEqual(list.map((p) => [p.num, p.state, p.owner?.id ?? null]), [['10', 'OPEN', 'T-2'], ['7', 'MERGED', 'T-1'], ['9', 'MERGED', null], ['8', 'CLOSED', null], ['11', null, null]]);
});

test('taskPrs: the monitor reads named PRs no task opened until they are merged or closed', () => {
  const a = task('T-1', { prUrl: `${G}7`, links: [`${G}8`, `${G}9`, `${G}10`], prStates: { [`${G}9`]: 'MERGED', [`${G}10`]: 'OPEN' } });
  const b = task('T-2', { prUrl: `${G}8`, summary: `see ${G}11` });
  assert.deepEqual(extraPrs([a, b], REPOS), [`${G}11`, `${G}10`]);
  assert.deepEqual(extraPrs([a, b], REPOS, 1), [`${G}11`]);
});

test('taskPrs: a named PR that keeps failing to read is asked for only in full rounds, and a read clears it (T-0322)', () => {
  const a = 'https://ghe.other/o/r/pull/1';
  const b = 'https://github.com/o/r/pull/2';
  let misses = new Map<string, number>();
  for (let i = 0; i < EXTRA_MISSES_MAX; i++) {
    assert.deepEqual(extrasToAsk([a, b], misses, false), [a, b]);
    misses = nextMisses(misses, [a, b], [a, b], new Set([b]));
  }
  assert.deepEqual(extrasToAsk([a, b], misses, false), [b]);
  assert.deepEqual(extrasToAsk([a, b], misses, true), [a, b]);
  assert.deepEqual([...nextMisses(misses, [b], [b], new Set())], [[b, 1]], 'a PR no longer named is forgotten');
  misses = nextMisses(misses, [a, b], [a, b], new Set([a, b]));
  assert.deepEqual([...misses], []);
});

test('taskPrs: a result card lists the PRs its own report named, not the other turns of the task', () => {
  const x = task('T-1', { prUrl: `${G}7`, summary: `${G}8`, links: [`${G}9`] });
  assert.deepEqual(taskPrs(x, [x], REPOS, [`${G}10`]).map((p) => p.num), ['7', '10']);
  assert.deepEqual(taskPrs(x, [x], REPOS, []).map((p) => p.num), ['7']);
  assert.deepEqual(taskPrs(x, [x], REPOS).map((p) => p.num), ['7', '8', '9']);
});

test('taskPrs: of two tasks on one PR the one read owns it; an owner not read yet leaves the state kept on the task', () => {
  const x = task('T-1', { links: [`${G}8`], prStates: { [`${G}8`]: 'MERGED' } });
  const fix = task('T-3', { prUrl: `${G}8` });
  assert.deepEqual(taskPrs(x, [x, fix], REPOS).map((p) => [p.state, p.owner?.id]), [['MERGED', 'T-3']]);
  const read = task('T-2', { prUrl: `${G}8`, prState: 'OPEN' });
  assert.deepEqual(taskPrs(x, [x, read, fix], REPOS).map((p) => [p.state, p.owner?.id]), [['OPEN', 'T-2']]);
});

test('taskPrs: a PR of a repository the app does not have is a link, not a chip, and is not read (T-0601)', () => {
  const cited = 'https://github.com/other/viewer/pull/5';
  const x = task('T-1', { prUrl: `${G}7`, prState: 'OPEN', summary: `As in ${cited}`, links: [`[pan and zoom](${cited})`, `${G}8`, 'https://example.org/docs'] });
  const prs = taskPrs(x, [x], REPOS);
  assert.deepEqual(prs.map((p) => p.num), ['7', '8']);
  assert.deepEqual(extraPrs([x], REPOS), [`${G}8`]);
  assert.deepEqual(notChips(reportLinks(x.links!.join('\n'), [x.prUrl]), prs).map((l) => l.url), [cited, 'https://example.org/docs']);
  // A local-only repository has no PRs, whatever its folder is called.
  assert.deepEqual(extraPrs([x], [{ url: 'C:/other/viewer', local: true }]), []);
});

test('taskPrs: a PR a task opened is a chip on the tasks that name it, also when its repository is no longer listed', () => {
  const x = task('T-1', { links: [`${G}8`] });
  const opener = task('T-2', { prUrl: `${G}8`, prState: 'MERGED' });
  assert.deepEqual(taskPrs(x, [x, opener], []).map((p) => [p.num, p.state, p.owner?.id]), [['8', 'MERGED', 'T-2']]);
});

test('taskPrs: states read are kept on each task that names the PR', () => {
  const a = task('T-1', { links: [`${G}8`] });
  const b = task('T-2', { summary: `${G}8` });
  assert.equal(keepPrStates([a, b], new Map([[`${G}8`, 'MERGED' as const]])), true);
  assert.deepEqual([a.prStates, b.prStates], [{ [`${G}8`]: 'MERGED' }, { [`${G}8`]: 'MERGED' }]);
  assert.equal(keepPrStates([a, b], new Map([[`${G}8`, 'MERGED' as const]])), false);
});

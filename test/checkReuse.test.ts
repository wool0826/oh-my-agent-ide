import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_PASSES, PASS_MS, modulesPrint, passId, passedAt, withPass, withoutPasses, askedMark, type CheckFacts, type KeptPass } from '../src/shared/checkReuse';

const NOW = Date.parse('2026-12-31T10:00:00.000Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const facts: CheckFacts = { repo: '/r', kind: 'full', cmds: ['npm test', 'npm run e2e:affected'], tree: 't1', base: 'b1', modules: 'm1', node: 'v24.0.0x64' };
const pass = (id: string, at = ago(0), repo = '/r'): KeptPass => ({ id, repo, at });

test('checkReuse: only a run with every fact the same is the same run', () => {
  assert.equal(passId({ ...facts, cmds: [...facts.cmds] }), passId(facts));
  const other: Partial<CheckFacts>[] = [
    { repo: '/s' }, { kind: 'noE2e' }, { kind: 'build' }, { kind: 'screens' }, { cmds: ['npm test'] }, { tree: 't2' }, { base: 'b2' }, { modules: 'm2' }, { node: 'v26.0.0x64' }, { files: ['a.css'] },
  ];
  assert.equal(new Set([passId(facts), ...other.map((o) => passId({ ...facts, ...o }))]).size, other.length + 1);
  assert.equal(passId({ ...facts, files: ['a', 'b'] }), passId({ ...facts, files: ['b', 'a'] }));
});

test('checkReuse: a pass counts for three days, and not from the future', () => {
  assert.equal(passedAt([pass('a', ago(PASS_MS - 1))], 'a', NOW), ago(PASS_MS - 1));
  assert.equal(passedAt([pass('a', ago(PASS_MS))], 'a', NOW), null);
  assert.equal(passedAt([pass('a', ago(-1000))], 'a', NOW), null);
  assert.equal(passedAt([pass('a', 'not a date')], 'a', NOW), null);
  assert.equal(passedAt([pass('a')], 'b', NOW), null);
});

test('checkReuse: the newest passes are kept, each once, without the old ones', () => {
  const full = Array.from({ length: MAX_PASSES }, (_, i) => pass(`p${i}`));
  const next = withPass(full, pass('new'), NOW);
  assert.deepEqual([next.length, next[0]!.id, next.at(-1)!.id], [MAX_PASSES, 'p1', 'new']);
  assert.deepEqual(withPass([pass('a', ago(PASS_MS)), pass('b', ago(5))], pass('b'), NOW), [pass('b')]);
});

test('checkReuse: one repository\'s passes are forgotten, or all', () => {
  const kept = [pass('a'), pass('b', ago(0), '/s')];
  const one = withoutPasses(kept, '/r', NOW), all = withoutPasses(kept, null, NOW);
  assert.deepEqual([passedAt(one, 'a', NOW), passedAt(one, 'b', NOW), passedAt(all, 'b', NOW)], [null, ago(0), null]);
  // Each asking is told apart, for the repository it is about.
  assert.notEqual(askedMark(one, '/r'), askedMark(kept, '/r'));
  assert.equal(askedMark(one, '/s'), askedMark(kept, '/s'));
  assert.notEqual(askedMark(all, '/s'), askedMark(kept, '/s'));
  assert.notEqual(askedMark(withoutPasses(one, '/r', NOW + 1), '/r'), askedMark(one, '/r'));
});

test('checkReuse: the installed packages are known by npm\'s record and each folder, and unknown with a link or another manager', () => {
  const a = { name: 'a', link: false, mtime: 1 }, b = { name: '@s/b', link: false, mtime: 2 };
  const one = modulesPrint({ lock: 'L', entries: [a, b] });
  assert.equal(modulesPrint({ lock: 'L', entries: [b, a, { name: '.cache', link: false, mtime: 9 }] }), one, 'order and caches do not count');
  assert.notEqual(modulesPrint({ lock: 'M', entries: [a, b] }), one);
  assert.notEqual(modulesPrint({ lock: 'L', entries: [{ ...a, mtime: 3 }, b] }), one);
  assert.equal(modulesPrint({ lock: 'L', entries: [a, { ...b, link: true }] }), null);
  assert.equal(modulesPrint({ lock: null, entries: [a] }), null);
  assert.equal(modulesPrint(null), 'none');
});

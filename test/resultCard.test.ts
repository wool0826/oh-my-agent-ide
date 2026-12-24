import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RESULT_ZONES, cardDiff, diffKey, linkSource, resultZones } from '../src/shared/resultCard';

test('resultCard: the zones go head, body, files, PRs, links, foot', () => {
  assert.deepEqual([...RESULT_ZONES], ['head', 'body', 'files', 'prs', 'links', 'foot']);
  const z = resultZones({ foot: 'f', links: 'l', head: 'h', prs: 'p', files: 'fi', body: 'b' });
  assert.deepEqual(z.map((x) => x.zone), ['head', 'body', 'files', 'prs', 'links', 'foot']);
  assert.deepEqual(z.map((x) => x.html), ['h', 'b', 'fi', 'p', 'l', 'f']);
});

test('resultCard: a zone with nothing in it is left out', () => {
  assert.deepEqual(resultZones({ head: 'h', body: '', files: undefined, links: '  ', foot: null }).map((x) => x.zone), ['head']);
  assert.deepEqual(resultZones({}), []);
});

test('resultCard: a link shows its host beside a name that is not the host', () => {
  assert.equal(linkSource({ kind: 'artifact', url: 'https://claude.ai/artifact/abc', name: 'Release notes' }), 'claude.ai');
  assert.equal(linkSource({ kind: 'link', url: 'https://www.example.com/a', name: 'Notes' }), 'example.com');
});

test('resultCard: an artifact with no title shows the start of its id beside its host', () => {
  assert.equal(linkSource({ kind: 'artifact', url: 'https://claude.ai/artifact/VzTNjCCqpZf2qqGfZ8r1ap', name: '' }), 'claude.ai · VzTNjC');
  assert.equal(linkSource({ kind: 'artifact', url: 'https://claude.ai/code/artifact/3f2a9c1e-0b1d', name: '' }), 'claude.ai · 3f2a9c');
});

test('resultCard: no host for a link named by its host, a PR, or an address that does not parse', () => {
  assert.equal(linkSource({ kind: 'link', url: 'https://example.com/notes', name: 'example.com' }), '');
  assert.equal(linkSource({ kind: 'pr', url: 'https://github.com/o/r/pull/7', name: '7' }), '');
  assert.equal(linkSource({ kind: 'link', url: 'not a url', name: 'x' }), '');
});

test("resultCard: the Changes button opens its Worker's tab with the files its branch changed", () => {
  const w = { id: 'W-01', repo: 'demo', taskIds: ['T-0001', 'T-0002'] };
  assert.deepEqual(cardDiff({ id: 'T-0002', workerId: 'W-01', changedFiles: ['a.ts', 'b.ts'] }, [w]), { worker: 'W-01', n: 2 });
});

test('resultCard: no Changes button once the Worker moved on, without a repository, or with nothing changed', () => {
  const w = { id: 'W-01', repo: 'demo', taskIds: ['T-0001', 'T-0002'] };
  assert.equal(cardDiff({ id: 'T-0001', workerId: 'W-01', changedFiles: ['a.ts'] }, [w]), null);
  assert.equal(cardDiff({ id: 'T-0002', workerId: 'W-01', changedFiles: ['a.ts'] }, [{ ...w, repo: null }]), null);
  assert.equal(cardDiff({ id: 'T-0002', workerId: 'W-01', changedFiles: [] }, [w]), null);
  assert.equal(cardDiff({ id: 'T-0002', workerId: 'W-01', changedFiles: null }, [w]), null);
  assert.equal(cardDiff({ id: 'T-0002', workerId: null, changedFiles: ['a.ts'] }, [w]), null);
  assert.equal(cardDiff({ id: 'T-0002', workerId: 'W-09', changedFiles: ['a.ts'] }, [w]), null);
});

test('resultCard: the key of the Changes buttons moves when the files arrive, change in number or the Worker goes on', () => {
  const w = [{ id: 'W-01', repo: 'demo', taskIds: ['T-0001'] }];
  const x = { id: 'T-0001', workerId: 'W-01', changedFiles: null as string[] | null };
  assert.equal(diffKey([x], w), '');
  assert.equal(diffKey([{ ...x, changedFiles: ['a'] }], w), 'T-0001=W-01/1');
  assert.notEqual(diffKey([{ ...x, changedFiles: ['a', 'b'] }], w), diffKey([{ ...x, changedFiles: ['a'] }], w));
  assert.equal(diffKey([{ ...x, changedFiles: ['a'] }], [{ ...w[0], taskIds: ['T-0001', 'T-0002'] }]), '');
});

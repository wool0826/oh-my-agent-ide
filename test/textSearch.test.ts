import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PALETTE_LEAD, searchItems, searchWords, snippet, textMatches } from '../src/shared/textSearch';

test('every word has to be in the text, in any case and any order', () => {
  const w = searchWords('  Tax  ROUND ');
  assert.deepEqual(w, ['tax', 'round']);
  assert.equal(textMatches('We round the tax once.', w), true);
  assert.equal(textMatches('We round it once.', w), false);
  assert.equal(textMatches('anything', []), false);
  assert.equal(textMatches('세금을 한 번만 반올림합니다', searchWords('반올림 세금')), true);
});

test('the snippet is one line around the first word found', () => {
  const text = `${'a '.repeat(60)}the tax is\nrounded twice ${'b '.repeat(60)}`;
  const s = snippet(text, ['tax'], 12);
  assert.match(s, /^….*the tax is round…$/);
  assert.ok(!s.includes('\n'));
  assert.equal(snippet('short text', ['short']), 'short text');
  assert.equal(snippet('no hit here', ['zzz'], 3), 'no hit…');
});

test('for the palette, little stands before the word found, and words that stand together win over an earlier one', () => {
  const text = '설정 화면의 잠금 그림이 눈에 잘 띄지 않아서 여러 번 확인했는데 이 자물쇠를 잠금 표시로 바꾸면 좋겠어요.';
  const [hit] = searchItems([{ ts: 't', text }], '잠금 표', 1, () => 'c1', 'chat');
  assert.match(hit.snippet, /^….*잠금 표시로 바꾸면/);
  assert.equal(hit.snippet.indexOf('잠금 표'), PALETTE_LEAD + 1);
  // Not together: the first of them.
  assert.match(snippet(text, ['표시로', '설정'], 20), /^설정 화면/);
});

test('the newest matches come first, up to the limit', () => {
  const items = [1, 2, 3, 4].map((n) => ({ id: `c${n}`, ts: `2026-11-2${n}`, text: n === 3 ? 'nothing' : `deploy ${n}` }));
  const hits = searchItems(items, 'deploy', 2, (x) => x.id, 'chat');
  assert.deepEqual(hits.map((h) => [h.where, h.id, h.snippet]), [['chat', 'c4', 'deploy 4'], ['chat', 'c2', 'deploy 2']]);
  assert.deepEqual(searchItems(items, '', 5, (x) => x.id, 'chat'), []);
});

test('for an agent, the excerpt is longer, cut from the cleaned text, and names its task', () => {
  const token = 'sk-ant-api03-' + 'Q'.repeat(40);
  const items = [{ id: 'c1', ts: 't', text: `${'w '.repeat(30)}${token} broke the deploy step` }];
  const plain = searchItems(items, 'deploy', 1, (x) => x.id, 'chat')[0];
  assert.match(plain.snippet, /QQQQ/, 'the palette cuts the raw text');
  assert.equal(plain.task, undefined);
  const agent = searchItems(items, 'deploy', 1, (x) => x.id, 'chat', { radius: 200, clean: (t) => t.replace(/sk-ant-[\w-]+/g, 'sk-ant-***'), task: () => 'T-0198' })[0];
  assert.ok(!agent.snippet.includes('Q'), agent.snippet);
  assert.match(agent.snippet, /^w w .*sk-ant-\*\*\* broke the deploy step$/);
  assert.equal(agent.task, 'T-0198');
});

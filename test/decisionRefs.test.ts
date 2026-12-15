import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decisionRefs, MAX_REFS, optionPictures, optionView, questionRefs, refKind, refLabel, shortRefs, textRefs, toRef } from '../src/shared/decisionRefs';
import type { DecisionRef } from '../src/shared/types';

const ART = 'https://claude.ai/artifact/946DZsAso6rjef34qgBkxn';

test('decisionRefs: a text names its URLs and its absolute file paths, without the punctuation around them', () => {
  const refs = textRefs(`시안: ${ART}를 보세요. 보고서는 C:\\work\\T-1\\report.md, 그림은 "/tmp/w/tray-after.png".`);
  assert.deepEqual(refs, [
    { url: ART },
    { path: 'C:\\work\\T-1\\report.md' },
    { path: '/tmp/w/tray-after.png' },
  ]);
});

test('decisionRefs: a relative path, a folder and a word with a slash are not refs', () => {
  assert.deepEqual(textRefs('see docs/decisions/a.md, C:\\work\\T-1 and and/or /usr/bin'), []);
});

test('decisionRefs: a Markdown link keeps its words as the name; a PR and a bare page do not get one', () => {
  const refs = textRefs(`[Inbox mock-ups](${ART}) https://github.com/o/r/pull/7 https://example.com/x`);
  assert.deepEqual(refs, [{ url: ART, name: 'Inbox mock-ups' }, { url: 'https://github.com/o/r/pull/7' }, { url: 'https://example.com/x' }]);
});

test('decisionRefs: an option description\'s refs are that option\'s, and win over the same link in the question', () => {
  const refs = decisionRefs({
    options: [{ label: 'A', description: `Mock-up ${ART}` }, { label: 'B', description: 'C:\\w\\b.png' }],
    texts: [`Which one? ${ART} and C:\\w\\notes.md`],
  });
  assert.deepEqual(refs, [{ url: ART, option: 'A' }, { path: 'C:\\w\\b.png', option: 'B' }, { path: 'C:\\w\\notes.md' }]);
});

test('decisionRefs: two options may share one mock-up, and the question then does not list it again', () => {
  const refs = decisionRefs({ options: [{ label: 'A', description: ART }, { label: 'B', description: `${ART} too` }], texts: [ART] });
  assert.deepEqual(refs, [{ url: ART, option: 'A' }, { url: ART, option: 'B' }]);
});

test('decisionRefs: given refs come first; one for an option the decision lacks is the question\'s', () => {
  const given = [toRef(ART, 'Mock-ups', 'Z'), toRef('C:\\w\\a.png', null, 'A')].filter((r): r is DecisionRef => !!r);
  const refs = decisionRefs({ given, options: [{ label: 'A' }, { label: 'B' }], texts: [`${ART}#top`] });
  assert.deepEqual(refs, [{ url: ART, name: 'Mock-ups' }, { path: 'C:\\w\\a.png', option: 'A' }]);
});

test('decisionRefs: the same file in other slashes or case is one ref, and a card keeps at most MAX_REFS', () => {
  assert.equal(decisionRefs({ options: [], texts: ['C:\\w\\a.md C:/W/A.md'] }).length, 1);
  const many = Array.from({ length: MAX_REFS + 5 }, (_, i) => `https://example.com/p${i}`).join(' ');
  assert.equal(decisionRefs({ options: [], texts: [many] }).length, MAX_REFS);
});

test('decisionRefs: toRef takes a URL or an absolute path and nothing else', () => {
  assert.deepEqual(toRef(' https://example.com/a. '), { url: 'https://example.com/a' });
  assert.deepEqual(toRef('/srv/a.md', ' Notes '), { path: '/srv/a.md', name: 'Notes' });
  assert.equal(toRef('docs/a.md'), null);
  assert.equal(toRef('C:\\My Files\\a.md'), null);
});

test('decisionRefs: a chip reads its name, a PR number, Artifact, the host or the file name', () => {
  assert.equal(refLabel({ url: ART, name: 'Mock' }, 'Artifact'), 'Mock');
  assert.equal(refLabel({ url: ART }, 'Artifact'), 'Artifact');
  assert.equal(refLabel({ url: 'https://github.com/o/r/pull/12' }, 'Artifact'), 'PR #12');
  assert.equal(refLabel({ url: 'https://www.example.com/a' }, 'Artifact'), 'example.com');
  assert.equal(refLabel({ path: 'C:\\w\\report.md' }, 'Artifact'), 'report.md');
  assert.deepEqual([{ url: ART }, { url: 'https://x.dev' }, { path: '/a/b.png' }, { path: '/a/b.md' }].map(refKind), ['artifact', 'link', 'image', 'file']);
});

test('decisionRefs: the Refs row shows three and "+N" from four, all of them once open, and never an option\'s', () => {
  const refs: DecisionRef[] = [...[1, 2, 3, 4, 5].map((i) => ({ url: `https://x.dev/${i}` })), { url: 'https://x.dev/o', option: 'A' }];
  assert.deepEqual(questionRefs(refs, false), { all: refs.slice(0, 5), shown: 3, more: 2 });
  assert.deepEqual(questionRefs(refs, true).more, 0);
  assert.deepEqual(questionRefs(refs.slice(0, 3), false), { all: refs.slice(0, 3), shown: 3, more: 0 });
  assert.equal(questionRefs(null, false).all.length, 0);
});

test('decisionRefs: an option\'s view shows its picture, else opens its page, else its file', () => {
  const refs: DecisionRef[] = [
    { url: ART, option: 'A' }, { path: '/w/a.png', option: 'A' },
    { url: ART + 'b', option: 'B' },
    { path: '/w/c.md', option: 'C' },
  ];
  assert.deepEqual(optionView(refs, 'A'), { image: '/w/a.png' });
  assert.deepEqual(optionView(refs, 'B'), { url: ART + 'b' });
  assert.deepEqual(optionView(refs, 'C'), { path: '/w/c.md' });
  assert.equal(optionView(refs, 'D'), null);
});

test('decisionRefs: the viewer steps through the options\' pictures in the options\' order, each with its option\'s page', () => {
  const refs: DecisionRef[] = [{ path: '/w/b.png', option: 'B' }, { path: '/w/a.png', option: 'A' }, { url: ART, option: 'A' }, { path: '/w/q.png' }];
  assert.deepEqual(optionPictures(refs, [{ label: 'A' }, { label: 'B' }]), [
    { option: 'A', path: '/w/a.png', url: ART },
    { option: 'B', path: '/w/b.png', url: null },
  ]);
});

test('decisionRefs: an option button reads its links and file paths by their short names', () => {
  assert.equal(shortRefs(`Refs row C:\\w\\inbox-a.png, ${ART} and https://github.com/o/r/pull/3.`, 'Artifact'), 'Refs row inbox-a.png, Artifact and PR #3.');
  assert.equal(shortRefs('[Deck](https://claude.ai/artifact/x1) /srv/out/b.md', 'Artifact'), 'Deck b.md');
  assert.equal(shortRefs('and/or C:\\w', 'Artifact'), 'and/or C:\\w');
});

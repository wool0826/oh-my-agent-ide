import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardLinks, linkKey, linkUrl, linkify, mergeLinks, reportLinks, resultLinkList, shortUrls, urlEnd } from '../src/shared/linkify';

const PR = 'https://github.com/wool0826/oh-my-agent-ide/pull/27';
const a = (url: string) => `<a tabindex="0" role="link" data-action="open-url" data-href="${url}">${url}</a>`;

test('a sentence-ending period stays outside the link', () => {
  assert.equal(linkify(`Opened ${PR}. CI is running.`), `Opened ${a(PR)}. CI is running.`);
  assert.equal(linkify(`${PR}.`), `${a(PR)}.`);
});

test('other trailing punctuation stays outside too', () => {
  for (const p of [',', ';', ':', '!', '?', '...', '?!']) assert.equal(linkify(`${PR}${p} next`), `${a(PR)}${p} next`);
});

test('a Korean particle stuck to the URL stays outside', () => {
  assert.equal(linkify(`${PR}을 확인해 주세요.`), `${a(PR)}을 확인해 주세요.`);
  assert.equal(linkify(`PR은 ${PR}입니다.`), `PR은 ${a(PR)}입니다.`);
});

test('a closing bracket belongs to the URL only with its opening one', () => {
  assert.equal(linkify(`(see ${PR})`), `(see ${a(PR)})`);
  assert.equal(linkify(`(${PR}).`), `(${a(PR)}).`);
  assert.equal(linkify(`[PR](${PR})`), `[PR](${a(PR)})`);
  assert.equal(linkify(`[${PR}]`), `[${a(PR)}]`);
  const wiki = 'https://example.com/wiki/Queue_(waiting)';
  assert.equal(linkify(`문서(${wiki})도 고쳤습니다.`), `문서(${a(wiki)})도 고쳤습니다.`);
});

test('dots, queries and fragments inside the URL are kept', () => {
  const u = 'https://example.com/a.b/c.html?x=1&amp;y=2#top';
  assert.equal(linkify(`${u}.`), `${a(u)}.`);
  const amp = 'https://example.com/?q=a&amp;';
  assert.equal(linkify(amp), a(amp));
});

test('an escaped quote or angle bracket ends the URL', () => {
  assert.equal(linkify(`&quot;${PR}&quot; and &lt;${PR}&gt;`), `&quot;${a(PR)}&quot; and &lt;${a(PR)}&gt;`);
  assert.equal(linkify(`&#39;${PR}&#39;.`), `&#39;${a(PR)}&#39;.`);
});

test('text without a real URL is left alone', () => {
  assert.equal(linkify('no links here.'), 'no links here.');
  assert.equal(linkify('https://. and http://'), 'https://. and http://');
});

test('several URLs in one text', () => {
  const other = 'https://github.com/wool0826/oh-my-agent-ide/pull/26';
  assert.equal(linkify(`${other}, ${PR}.`), `${a(other)}, ${a(PR)}.`);
});

test('urlEnd gives the length of the URL in a run', () => {
  assert.equal(urlEnd(`${PR}.`), PR.length);
  assert.equal(urlEnd(PR), PR.length);
});

test('a report names its links once each, by a short name, without the task\'s own PR', () => {
  const text = `RESULT: Published [Release notes 0.7](https://claude.ai/artifact/2hL45) and opened ${PR}.\nPR: ${PR}\nAlso https://claude.ai/code/artifact/ab-12, https://www.example.com/x and https://claude.ai/artifact/2hL45 again.`;
  assert.deepEqual(reportLinks(text), [
    { url: 'https://claude.ai/artifact/2hL45', kind: 'artifact', name: 'Release notes 0.7' },
    { url: PR, kind: 'pr', name: '27' },
    { url: 'https://claude.ai/code/artifact/ab-12', kind: 'artifact', name: '' },
    { url: 'https://www.example.com/x', kind: 'link', name: 'example.com' },
  ]);
  assert.deepEqual(reportLinks(text, [PR]).map((l) => l.kind), ['artifact', 'artifact', 'link']);
  assert.deepEqual(reportLinks('no links here'), []);
});

test('a line that cannot hold links reads the short names', () => {
  assert.equal(shortUrls(`Published https://claude.ai/artifact/2hL45 and ${PR}.`, 'Artifact'), 'Published Artifact and PR #27.');
  assert.equal(shortUrls('See [the notes](https://claude.ai/artifact/2hL45).', 'Artifact'), 'See the notes.');
});

test('emphasis around a URL and a trailing slash do not change which link it is', () => {
  assert.deepEqual(reportLinks('See **https://example.com/a** and [Docs](https://example.com/d/) at https://example.com/d'),
    [{ url: 'https://example.com/a', kind: 'link', name: 'example.com' }, { url: 'https://example.com/d/', kind: 'link', name: 'Docs' }]);
});

test('full-width punctuation after a URL is not part of it', () => {
  const art = 'https://claude.ai/artifact/2hL4515n1HmJCSDrwV96T7';
  assert.equal(linkify(`보고서（${art}）를 보세요`), `보고서（${a(art)}）를 보세요`);
  assert.deepEqual(reportLinks(`${art}、다음 ${art}。`).map((l) => l.url), [art]);
  assert.equal(shortUrls(`게시함（${art}）`, 'Artifact'), '게시함（Artifact）');
});

test('a report keeps the artifacts and PRs it names, and every URL on its LINK and FILE lines', () => {
  const text = [
    'RESULT: Wrote the audit',
    `PR: ${PR}`,
    'LINK: https://example.com/notes',
    'FILE: https://claude.ai/code/artifact/0b7c9e1a-1f2d-4c3b-9a8e-123456789abc',
    '',
    '아티팩트: [UI audit](https://claude.ai/artifact/2hL4515n1HmJCSDrwV96T7)',
    'Also https://github.com/o/r/pull/9, see https://docs.example.com/guide for background.',
  ].join('\n');
  assert.deepEqual(resultLinkList(text, [PR]), [
    'https://example.com/notes',
    'https://claude.ai/code/artifact/0b7c9e1a-1f2d-4c3b-9a8e-123456789abc',
    '[UI audit](https://claude.ai/artifact/2hL4515n1HmJCSDrwV96T7)',
    'https://github.com/o/r/pull/9',
  ]);
  // A kept title reads back as the link's name.
  assert.equal(reportLinks(resultLinkList(text, [PR]).join('\n'))[2].name, 'UI audit');
  assert.deepEqual(resultLinkList('RESULT: Done'), []);
});

test('a kept link reads back its URL, titled or not', () => {
  assert.equal(linkUrl('[UI audit](https://claude.ai/artifact/abc)'), 'https://claude.ai/artifact/abc');
  assert.equal(linkUrl('https://claude.ai/artifact/abc'), 'https://claude.ai/artifact/abc');
  // Percent-encoded full-width text in a URL stays in it.
  assert.deepEqual(reportLinks('https://example.com/a%EF%BC%8Cb?q=%E3%80%81').map((l) => l.url), ['https://example.com/a%EF%BC%8Cb?q=%E3%80%81']);
});

test('linkify: the links of a task add up over its reports, once per URL and without its own PR', () => {
  const doc = 'https://claude.ai/artifact/abc';
  assert.deepEqual(mergeLinks(null, [doc, PR], PR), [doc]);
  assert.deepEqual(mergeLinks([doc], [`[Plan](${doc})`, 'https://example.com/b'], PR), [`[Plan](${doc})`, 'https://example.com/b']);
  assert.deepEqual(mergeLinks([doc], [], null), [doc]);
});

test('linkify: an old artifact a sentence names is not a result once a LINK line names the new one (T-0263)', () => {
  const text = [
    'RESULT: Published the second draft',
    'LINK: https://claude.ai/artifact/VzTNjCCqpZf2qqGfZ8r1ap',
    '',
    '이전 아티팩트(https://claude.ai/artifact/JFNWdPEpDLbWYxw2BN4PUB)는 건드리지 않았고, 새 시안만 게시했습니다.',
  ].join('\n');
  assert.deepEqual(resultLinkList(text), ['https://claude.ai/artifact/VzTNjCCqpZf2qqGfZ8r1ap']);
});

test('linkify: a link the task was handed is a result only on a LINK or FILE line (T-0263)', () => {
  const given = 'Revise the draft at https://claude.ai/artifact/OLD1 and follow https://github.com/o/r/pull/5.';
  assert.deepEqual(resultLinkList('RESULT: Reviewed https://claude.ai/artifact/OLD1 against https://github.com/o/r/pull/5', [], given), []);
  // Updated in place: the same page is the result.
  assert.deepEqual(resultLinkList('RESULT: Revised it\nLINK: https://claude.ai/artifact/OLD1', [], given), ['https://claude.ai/artifact/OLD1']);
  // Without a LINK line, an artifact it made in a sentence is still kept.
  assert.deepEqual(resultLinkList('RESULT: Made a new one at https://claude.ai/artifact/NEW2 from https://claude.ai/artifact/OLD1', [], given), ['https://claude.ai/artifact/NEW2']);
});

test('linkify: one link written two ways is one link (T-0263)', () => {
  assert.equal(linkKey('HTTP://Claude.AI/artifact/abc/#top'), 'https://claude.ai/artifact/abc');
  assert.equal(linkKey('https://claude.ai/artifact/abc?v=2'), 'https://claude.ai/artifact/abc');
  // Outside artifacts the query names another page.
  assert.notEqual(linkKey('https://example.com/a?p=1'), linkKey('https://example.com/a?p=2'));
  assert.deepEqual(reportLinks('LINK: https://claude.ai/artifact/abc\nsee https://claude.ai/artifact/abc?v=2#x').map((l) => l.url), ['https://claude.ai/artifact/abc']);
  assert.deepEqual(mergeLinks(['https://claude.ai/artifact/abc'], ['https://claude.ai/artifact/abc/'], null), ['https://claude.ai/artifact/abc/']);
  assert.deepEqual(mergeLinks(null, [`${PR}/`], PR), []);
});

test('linkify: a result card lists its own report\'s links, an older card the task\'s (T-0263)', () => {
  const task = ['https://claude.ai/artifact/A1', 'https://claude.ai/artifact/B2'];
  assert.deepEqual(cardLinks(['https://claude.ai/artifact/B2'], task, null).map((l) => l.url), ['https://claude.ai/artifact/B2']);
  assert.deepEqual(cardLinks([], task, null), []);
  assert.deepEqual(cardLinks(undefined, task, null).map((l) => l.url), task);
  assert.deepEqual(cardLinks(undefined, [PR], PR), []);
});

test('linkify: a bold label or list mark still makes a result line (T-0263)', () => {
  const text = 'RESULT: Done\n- **Artifact:** https://claude.ai/artifact/NEW2\n\n이전 시안 https://claude.ai/artifact/OLD1 은 그대로입니다.';
  assert.deepEqual(resultLinkList(text), ['https://claude.ai/artifact/NEW2']);
  assert.deepEqual(resultLinkList('RESULT: Done\n**LINK:** https://example.com/notes'), ['https://example.com/notes']);
});

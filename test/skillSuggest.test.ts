import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answered, asksOf, checked, enough, kindPrompt, likelyKind, mayCheck, nameWords, noSkillSuggest, pickOffer, RULE, savedSkill, scrub, type Ask, type Known } from '../src/shared/skillSuggest';
import type { ChatItem, SkillOffer, SkillSuggestState } from '../src/shared/types';

const DAY = 86_400_000;
const NOW = new Date(2026, 10, 20, 12).getTime();
let n = 0;
/** A message of the user's, `ago` days before NOW. */
const said = (text: string, ago = 0, over: Partial<ChatItem> = {}): ChatItem => ({ id: `m${++n}`, ts: new Date(NOW - ago * DAY).toISOString(), kind: 'user', text, ...over });
const texts = (c: ChatItem) => asksOf(c).map((a) => a.text);
const none = nameWords([]);
const known: Known = { skills: [], automations: [], scripts: [], memory: '' };

/** Four requests for release notes on four days, with other work between them. */
const NOTES = [
  said('Write release notes for the shop, grouped by feature', 9),
  said('Turn the merged work into release notes, short please', 6),
  said('release notes for the billing service in plain words', 3),
  said('Draft the release notes of this week for customers', 0),
];
const OTHER = [
  'Move the search field to the header', 'Show the total under the basket', 'Rename the profile page to account', 'Use a darker border on every card',
  'Let people sort orders by date', 'Compare two hosting offers for me', 'Explain how the cache is cleared', 'Remove the old import screen',
].map((x, i) => said(x, i % 8));
const all = [...NOTES, ...OTHER].flatMap(asksOf);
const last = NOTES[3].id;
const good = { same: [1, 2, 3, 4], keep: 'skill', covered: false, use: '', confidence: 'high', name: 'Release Notes', what: 'Writes customer notes', description: 'Writes notes. Use before a release.', body: '# Steps\n\n1. Read the merged work.' };
const offer = (over: Partial<SkillOffer> = {}): SkillOffer => ({ id: 'o1', name: 'release-notes', desc: 'Writes customer notes', md: 'x', msgs: NOTES.map((c) => c.id), asks: [{ at: '', text: 'x' }], status: 'pending', createdAt: new Date(NOW).toISOString(), ...over });

test('skillSuggest: a request is counted by its own words, without the quote, code, files and mentions with it', () => {
  assert.deepEqual(texts(said('Write the release notes\n```\nnpm run x\n```\n\n[Attached files]\n- C:\\a\\b.png')), ['Write the release notes']);
  assert.deepEqual(texts(said('> an older line\nWrite the release notes')), ['Write the release notes']);
});

test('skillSuggest: a numbered message is several requests', () => {
  assert.deepEqual(texts(said('1) Write the release notes 2) Move the search field up')), ['Write the release notes', 'Move the search field up']);
});

test('skillSuggest: short messages, pasted text, replies, automatic turns and files alone do not count', () => {
  for (const c of [
    said('ok'), said('진행'), said('x'.repeat(RULE.maxChars + 1)), said('Write the release notes', 0, { replyTo: 'm1' }),
    said('[Reply to Dispatcher]\n> Done\n\nWrite the release notes'), said('Write the release notes', 0, { by: { kind: 'auto', name: 'Nightly' } as ChatItem['by'] }),
    said('Write the release notes', 0, { kind: 'dispatcher' }), said('See the attached files.\n\n[Attached files]\n- C:\\a\\b.png'), said('/compact the whole chat'),
    said('Write the release notes', 0, { preset: { skills: ['notes'] } as ChatItem['preset'] }),
  ]) assert.deepEqual(texts(c), [], c.text.slice(0, 40));
});

test('skillSuggest: a report of something broken does not count', () => {
  for (const x of ['The save button is broken on the orders page', '저장 버튼이 안 보여요 확인해 주세요', '목록이 두 번 나오는 버그 고쳐 주세요']) assert.deepEqual(texts(said(x)), [], x);
});

test('skillSuggest: a message with a token in it does not count, and personal data is taken out of the others', () => {
  assert.deepEqual(texts(said(`Use sk-ant-${'a'.repeat(30)} for the release notes`)), []);
  const clean = scrub('Mail kim@example.com or 010-1234-5678 about C:\\Users\\somebody\\notes and /home/somebody/x');
  for (const x of ['kim@example.com', '1234-5678', 'somebody']) assert.ok(!clean.includes(x), x);
});

test('skillSuggest: phone numbers in any writing and Korean credential labels are taken out, plain numbers and words stay', () => {
  for (const x of ['01012345678', '010.1234.5678', '+82 10-1234-5678', '비밀번호: hunter22', '비번은 abc123!', 'API 키 = q1w2e3']) assert.ok(scrub(`전에 ${x} 다음`).includes('***'), x);
  for (const x of ['0.9.0 릴리즈 3개', '2026-12-31 14:00', '토큰은 적게 쓰는 방향으로', '비밀번호: 입력칸 추가']) assert.equal(scrub(x), x);
});

test('skillSuggest: what is known already goes to the helper model without personal data too', () => {
  const p = kindPrompt([], { ...known, scripts: ['mail kim@example.com'], memory: '- Call 010-1234-5678' }, [], 'English');
  assert.ok(!p.includes('kim@example.com') && !p.includes('1234-5678'));
});

test('skillSuggest: enough means four messages on three days, not the parts of one', () => {
  const ask = (msg: string, ago: number): Ask => ({ msg, at: NOW - ago * DAY, text: 'x' });
  assert.equal(enough([ask('a', 0), ask('b', 1), ask('c', 2), ask('d', 2)]), true);
  assert.equal(enough([ask('a', 0), ask('b', 1), ask('c', 2)]), false);
  assert.equal(enough([ask('a', 0), ask('b', 0), ask('c', 1), ask('d', 1)]), false);
  assert.equal(enough([ask('a', 0), ask('a', 1), ask('a', 2), ask('a', 3)]), false);
});

test('skillSuggest: requests that share the words of one kind of work are found, whatever they are about', () => {
  const got = likelyKind(all, last, noSkillSuggest(), none);
  assert.deepEqual([...got!.msgs].sort(), NOTES.map((c) => c.id).sort());
  assert.equal(got!.asks[0].msg, last);
});

test('skillSuggest: nothing is found for a request of its own, for older ones, or for the words of a repository name', () => {
  assert.equal(likelyKind(all, OTHER[0].id, noSkillSuggest(), none), null);
  const old = all.map((a) => (a.msg === NOTES[0].id ? { ...a, at: NOW - (RULE.days + 1) * DAY } : a));
  assert.equal(likelyKind(old, last, noSkillSuggest(), none), null);
  assert.equal(likelyKind(all, last, noSkillSuggest(), nameWords(['release-notes'])), null);
});

test('skillSuggest: a group already checked is not checked again, nor one the user said no to', () => {
  const msgs = NOTES.slice(0, 3).map((c) => c.id);
  assert.equal(likelyKind(all, last, checked(noSkillSuggest(), msgs, NOW), none), null);
  const no = answered({ checks: [], offers: [offer({ msgs })] }, 'o1', 'dismissed');
  assert.equal(likelyKind(all, last, no, none), null);
});

test('skillSuggest: a check that got no answer keeps its group free but counts for the day', () => {
  let s: SkillSuggestState = noSkillSuggest();
  for (let i = 0; i < RULE.checksPerDay; i++) s = checked(s, [], NOW);
  assert.ok(likelyKind(all, last, s, none));
  assert.equal(mayCheck(s, NOW), false);
  assert.equal(mayCheck(s, NOW + DAY), true);
});

test('skillSuggest: one card at a time and one a day', () => {
  assert.equal(mayCheck({ checks: [], offers: [offer({ createdAt: new Date(NOW - 5 * DAY).toISOString() })] }, NOW), false);
  assert.equal(mayCheck({ checks: [], offers: [offer({ status: 'dismissed' })] }, NOW), false);
  assert.equal(mayCheck({ checks: [], offers: [offer({ status: 'dismissed' })] }, NOW + DAY), true);
});

test('skillSuggest: an answered card keeps what it was about, not the draft or the requests', () => {
  const [o] = answered({ checks: [], offers: [offer()] }, 'o1', 'dismissed').offers;
  assert.deepEqual([o.status, o.name, o.desc, o.md, o.asks, o.msgs.length], ['dismissed', 'release-notes', 'Writes customer notes', '', [], 4]);
});

const asks = likelyKind(all, last, noSkillSuggest(), none)!.asks;

test('skillSuggest: a sure answer becomes a card with its draft and the requests it comes from', () => {
  const card = pickOffer(good, asks, known, [])!;
  assert.equal(card.name, 'release-notes');
  assert.equal(card.md, '---\nname: release-notes\ndescription: "Writes notes. Use before a release."\n---\n\n# Steps\n\n1. Read the merged work.\n');
  assert.equal(card.asks.length, 4);
  assert.equal(card.asks[0].text, NOTES[3].text);
});

test('skillSuggest: no card when unsure, better kept as something else, covered, or repeated too seldom by the app\'s count', () => {
  for (const over of [{ confidence: 'medium' }, { keep: 'preference' }, { keep: 'command' }, { keep: 'schedule' }, { keep: 'none' }, { covered: true }, { same: [1, 2, 3] }, { same: [1, 1, 1, 1] }, { same: 'all' }, { name: '노트' }, { what: '' }, { body: '' }]) {
    assert.equal(pickOffer({ ...good, ...over }, asks, known, []), null, JSON.stringify(over));
  }
  assert.equal(pickOffer(null, asks, known, []), null);
});

test('skillSuggest: a kind the user already answered is not offered under another name', () => {
  const past = [offer({ status: 'dismissed' })];
  assert.equal(pickOffer(good, asks, known, past), null);
  assert.equal(pickOffer({ ...good, name: 'other' }, asks, known, past), null);
});

test('skillSuggest: an existing skill for the work is named instead of a new draft', () => {
  const has = { ...known, skills: [{ name: 'notes', description: 'Release texts' }] };
  const card = pickOffer({ ...good, use: 'notes' }, asks, has, [])!;
  assert.deepEqual([card.name, card.use, card.md], ['notes', true, '']);
  // Closed once, the same skill is not named again, whatever the answer calls the work.
  assert.equal(pickOffer({ ...good, name: 'fresh', what: 'Another line', use: 'notes' }, asks, has, [offer({ name: 'notes', use: true, status: 'dismissed' })]), null);
  assert.equal(pickOffer({ ...good, name: 'fresh' }, asks, { ...known, skills: [{ name: 'notes', description: 'Writes customer notes' }] }, []), null);
});

test('skillSuggest: secrets and personal data never reach a draft', () => {
  assert.equal(pickOffer({ ...good, body: `Use glpat-${'a'.repeat(20)}` }, asks, known, []), null);
  const md = pickOffer({ ...good, body: 'Send to kim@example.com, password: hunter22 in C:\\Users\\somebody\\x' }, asks, known, [])!.md;
  for (const x of ['kim@example.com', 'hunter22', 'somebody']) assert.ok(!md.includes(x), x);
});

test('skillSuggest: the question lists the requests, what there is already and what was refused', () => {
  const p = kindPrompt(asks, { skills: [{ name: 'notes', description: 'Release texts' }], automations: ['Nightly'], scripts: ['deploy'], memory: '- Short reports' }, [offer({ status: 'dismissed' })], 'Korean');
  for (const x of ['1. (11/20) Draft the release notes', 'notes: Release texts', '- Nightly', '- deploy', '- Short reports', 'release-notes: Writes customer notes', 'in Korean']) assert.ok(p.includes(x), x);
});

test('skillSuggest: the saved text gets the chosen name and needs a description and a body', () => {
  assert.equal(savedSkill('---\r\nname: old\r\ndescription: Does it\r\n---\r\n\r\nSteps\r\n', 'new-name'), '---\nname: new-name\ndescription: Does it\n---\n\nSteps\n');
  assert.equal(savedSkill('---\nname: old\n---\n\nSteps', 'a'), null);
  assert.equal(savedSkill('---\ndescription: Does it\n---\n', 'a'), null);
  assert.equal(savedSkill('Steps only', 'a'), null);
});

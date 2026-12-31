import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ASKED_MAX, Outbox } from '../src/main/remote/bridge';
import { planAttachments } from '../src/main/remote/attach';
import { TelegramError, type UploadFile } from '../src/main/remote/telegramApi';
import type { AttachFile, AttachPick, Skipped } from '../src/shared/tgAttach';
import { TelegramLink, type LinkCrypt, type LinkStore } from '../src/main/remote/telegramLink';
import { cleanTelegram, type TelegramStored } from '../src/shared/remote';
import { decisionNews, type RemoteNews } from '../src/shared/remoteNotice';
import { decisionButtons } from '../src/shared/remoteDecision';
import { makeParts } from '../src/shared/decisionParts';
import { startTelegramStub, type TelegramStub } from './e2e/telegram-stub.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-bridge-'));
process.env.OMA_DATA_DIR = tmp;
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({ home: path.join(tmp, 'home'), language: 'en', accounts: [] }));

const crypt: LinkCrypt = { available: () => true, encrypt: (s) => `enc:${Buffer.from(s).toString('base64')}`, decrypt: (s) => Buffer.from(s.slice(4), 'base64').toString() };

const result = (n = 1, o: Partial<Extract<RemoteNews, { type: 'result' }>> = {}): RemoteNews =>
  ({ type: 'result', task: `T-${n}`, who: 'W-01', title: `Task ${n}`, summary: `Did ${n}.\n\`\`\`\nsecret code\n\`\`\``, ok: true, code: true, prUrl: `https://github.com/o/r/pull/${n}`, ...o });

async function withOutbox(fn: (s: TelegramStub, box: Outbox, link: TelegramLink, cfg: { quiet: boolean }) => Promise<void>, stored: Partial<TelegramStored> = {}) {
  const s = await startTelegramStub();
  const cell = { tokenEnc: crypt.encrypt(s.token), cfg: { ...cleanTelegram(null), enabled: true, botId: 123456789, botName: 'stub_bot', ownerId: 42, ownerName: 'Owner', ...stored } };
  const store: LinkStore = { load: () => ({ tokenEnc: cell.tokenEnc, cfg: { ...cell.cfg } }), save: (tokenEnc, c) => { cell.tokenEnc = tokenEnc; cell.cfg = { ...c }; } };
  const link = new TelegramLink(store, crypt, s.url, 1);
  const cfg = { quiet: false };
  const box = new Outbox(link, { quiet: () => cfg.quiet, gapMs: 5, backoff: () => 5, tries: 3 });
  try { await fn(s, box, link, cfg); } finally { await box.idle(); await link.halt(); await s.close(); }
}

test('remoteBridge: nothing is queued while Telegram is off or unpaired', () => withOutbox(async (s, box, link) => {
  await link.setEnabled(false);
  assert.equal(box.tell(result()), false);
  await link.setEnabled(true);
  await link.disconnect();
  assert.equal(box.tell(result()), false);
  assert.equal(s.state.sent.length, 0);
}));

test('remoteBridge: a result goes to the owner as a card in HTML, its PR as a button, and no code', () => withOutbox(async (s, box) => {
  assert.equal(box.tell(result()), true);
  await box.idle();
  assert.equal(s.state.sent.length, 1);
  const m = s.state.sent[0];
  assert.equal(m.chat_id, 42);
  assert.equal(m.parse_mode, 'HTML');
  assert.equal(m.html, '✅ <b>Task 1</b>\n<i>done · W-01 · #T1</i>\n<blockquote>Did 1.\n…</blockquote>');
  assert.deepEqual(m.reply_markup, { inline_keyboard: [
    [{ text: 'PR #1', url: 'https://github.com/o/r/pull/1' }],
    [{ text: '💬 Follow up', callback_data: 'w:T-1' }, { text: '🖥 Open on PC', callback_data: 'o:T-1' }],
  ] });
  assert.doesNotMatch(m.text, /secret code/);
  assert.equal(m.disable_notification, undefined);
}));

test('remoteBridge: a review addressed comes without a sound', () => withOutbox(async (s, box) => {
  box.tell(result(1, { step: 'review', label: 'review addressed' }));
  await box.idle();
  assert.equal(s.state.sent[0].disable_notification, true);
  assert.match(s.state.sent[0].text, /^🔧 Task 1\nreview addressed · W-01 · #T1 · PR #1\n/);
}));

test('remoteBridge: HTML Telegram will not parse goes once more as plain text, without its link buttons', () => withOutbox(async (s, box) => {
  s.failNext('sendMessage', 400, "Bad Request: can't parse entities");
  box.tell(result(1, { title: 'A <b> title' }));
  await box.idle();
  assert.equal(s.state.sent.length, 1);
  const m = s.state.sent[0];
  assert.equal(m.parse_mode, undefined);
  assert.equal(m.text, '✅ A <b> title\ndone · W-01 · #T1\nDid 1.\n…');
  assert.deepEqual(keys(m, true), ['w:T-1', 'o:T-1']);
  s.failNext('sendMessage', 400, "Bad Request: can't parse entities");
  box.tell(asked());
  await box.idle();
  assert.equal(s.state.sent[1].parse_mode, undefined);
  assert.deepEqual(keys(s.state.sent[1]), dataOf('abc'));
}));

test('remoteBridge: a kind switched off is not sent, and title only leaves out the summary and links', () => withOutbox(async (s, box, link) => {
  link.setPrefs({ events: { results: false } });
  assert.equal(box.tell(result()), false);
  link.setPrefs({ events: { results: true }, level: 'title' });
  box.tell(result(2));
  await box.idle();
  assert.equal(s.state.sent.length, 1);
  assert.equal(s.state.sent[0].text, '✅ Task 2\ndone · W-01 · #T2');
  assert.deepEqual(keys(s.state.sent[0], true), ['w:T-2', 'o:T-2']);
}));

test('remoteBridge: do-not-disturb hours and the rest of a burst come without a sound', () => withOutbox(async (s, box, _link, cfg) => {
  cfg.quiet = true;
  box.tell({ type: 'pr', task: 'T-9', title: 'Nine', merged: true, prUrl: null });
  await box.idle();
  cfg.quiet = false;
  box.tell(result(1));
  await box.idle();
  box.tell(result(2));
  await box.idle();
  assert.deepEqual(s.state.sent.map((m) => m.disable_notification ?? false), [true, false, true]);
}));

test('remoteBridge: the same news twice is sent once; news of one burst still waiting goes as separate cards, the rest silent', () => withOutbox(async (s, box) => {
  s.failNext('sendMessage', 500, 'Internal Server Error');
  box.tell(result(1));
  box.tell(result(1));
  box.tell({ type: 'error', text: 'Disk full' });
  box.tell({ type: 'error', text: 'Network down' });
  await box.idle();
  assert.equal(s.state.sent.filter((m) => /Task 1/.test(m.text)).length, 1);
  const errors = s.state.sent.filter((m) => /^⚠️ Error/.test(m.text));
  assert.deepEqual(errors.map((m) => [m.text.split('\n')[1], m.disable_notification ?? false]), [['Disk full', false], ['Network down', true]]);
}));

test('remoteBridge: a 429 waits its retry_after, then the message goes', () => withOutbox(async (s, box) => {
  s.failNext('sendMessage', 429, 'Too Many Requests: retry after 1', { parameters: { retry_after: 1 } });
  const t0 = Date.now();
  box.tell(result());
  await box.idle();
  assert.equal(s.state.sent.length, 1);
  assert.ok(Date.now() - t0 >= 950, 'waited about a second');
}));

test('remoteBridge: a message that keeps failing is dropped after its tries and the next one goes', () => withOutbox(async (s, box) => {
  s.failNext('sendMessage', 502, 'Bad Gateway', {}, 3);
  box.tell(result(1));
  box.tell({ type: 'pr', task: 'T-2', title: 'Two', merged: false, prUrl: null });
  await box.idle();
  assert.deepEqual(s.state.sent.map((m) => m.text.split('\n')[0]), ['⚪ Two']);
  box.tell(result(1));
  await box.idle();
  assert.equal(s.state.sent.length, 2, 'the dropped news is not a repeat');
}));

/** A channel without Telegram: `fail` decides what each send does, `sent` keeps what went. */
function fakeChannel(fail: (n: number) => Error | null = () => null) {
  const ch = { ready: true, sent: [] as string[], calls: 0, prefs: () => cleanTelegram(null).prefs,
    async send(text: string) { const e = fail(ch.calls++); if (e) throw e; ch.sent.push(text); return ch.sent.length; },
    async edit(_id: number, _text: string | null) {} };
  return ch;
}

test('remoteBridge: news told just as the queue runs dry still goes', async () => {
  const ch = fakeChannel();
  const box = new Outbox(ch, { quiet: () => false, gapMs: 0 });
  for (let depth = 0; depth < 12; depth++) {
    box.tell({ type: 'pr', task: `T-a${depth}`, title: 'A', merged: true, prUrl: null });
    let p: Promise<void> = Promise.resolve();
    for (let i = 0; i < depth; i++) p = p.then(() => {});
    void p.then(() => box.tell({ type: 'error', text: `late ${depth}` }));
    await box.idle();
  }
  assert.equal(ch.sent.filter((x) => /late/.test(x)).length, 12);
});

test('remoteBridge: nothing more goes once the channel is turned off during the gap', async () => {
  const ch = fakeChannel();
  const box = new Outbox(ch, { quiet: () => false, gapMs: 100 });
  box.tell({ type: 'pr', task: 'T-1', title: 'One', merged: true, prUrl: null });
  box.tell({ type: 'error', text: 'Two' });
  while (!ch.sent.length) await new Promise((r) => setTimeout(r, 5));
  ch.ready = false;
  await box.idle();
  assert.equal(ch.sent.length, 1);
});

test('remoteBridge: a message Telegram keeps refusing for speed is dropped in the end', async () => {
  const ch = fakeChannel((n) => (n < 11 ? new TelegramError('sendMessage', 'rate', 429, 'Too Many Requests', 0) : null));
  const box = new Outbox(ch, { quiet: () => false, gapMs: 0 });
  box.tell({ type: 'pr', task: 'T-1', title: 'One', merged: true, prUrl: null });
  box.tell({ type: 'error', text: 'Two' });
  await box.idle();
  assert.equal(ch.calls, 12);
  assert.deepEqual(ch.sent.map((x) => x.split('\n')[0]), ['⚠️ <b>Error</b>']);
});

test('remoteBridge: a revoked token empties the queue and marks the link invalid', () => withOutbox(async (s, box, link) => {
  s.revoke();
  box.tell(result(1));
  box.tell({ type: 'pr', task: 'T-2', title: 'Two', merged: true, prUrl: null });
  await box.idle();
  assert.equal(s.state.sent.length, 0);
  assert.equal(box.queue.size, 0);
  assert.equal(link.view().status, 'invalid');
  assert.equal(box.tell(result(3)), false);
}));

test('remoteBridge: a long answer goes in marked parts of at most 4096 characters, only the first with a sound', () => withOutbox(async (s, box) => {
  const text = Array.from({ length: 500 }, (_, i) => `line ${i} <tag> & ${'w'.repeat(10)}`).join('\n');
  box.tell({ type: 'reply', id: 'c-long', text });
  await box.idle();
  assert.equal(s.state.sent.length, 3);
  assert.ok(s.state.sent.every((m) => m.text.length <= 4096 && /^<blockquote expandable>/.test(m.html!)));
  assert.deepEqual(s.state.sent.map((m) => m.text.split('\n').at(-1)), ['1/3', '2/3', '3/3']);
  assert.deepEqual(s.state.sent.map((m) => m.disable_notification ?? false), [false, true, true]);
  assert.match(s.state.sent[0].text, /^line 0 <tag> & w/);
}));

test('remoteBridge: a Dispatcher answer goes without its code, and a reply to it on the phone finds its chat item', () => withOutbox(async (s, box) => {
  assert.equal(box.tell({ type: 'reply', id: 'c-1', text: 'Gave it to W-01.\n```\nrm -rf /\n```' }), true);
  await box.idle();
  assert.equal(s.state.sent.length, 1);
  assert.equal(s.state.sent[0].text, 'Gave it to W-01.\n…');
  assert.equal(box.sent.get(s.state.sent[0].message_id), 'c-1');
}));

test('remoteBridge: a result is remembered by its task, so a reply goes into the report\'s thread', () => withOutbox(async (s, box) => {
  box.tell(result(7));
  await box.idle();
  assert.equal(box.sent.get(s.state.sent[0].message_id), 'T-7');
}));

test('remoteBridge: the bot\'s own answer goes as a reply to the phone\'s message, whatever news is switched off', () => withOutbox(async (s, box, link) => {
  link.setPrefs({ events: { decisions: false, results: false, prs: false, errors: false, replies: false } });
  assert.equal(box.answer('STATUS', 55), true);
  assert.equal(box.answer('STATUS', 56), true, 'the same words twice are two answers');
  await box.idle();
  assert.deepEqual(s.state.sent.map((m) => [m.text, (m.reply_parameters as { message_id: number }).message_id]), [['STATUS', 55], ['STATUS', 56]]);
}));

test('remoteBridge: Dispatcher answers are switched off on their own', () => withOutbox(async (s, box, link) => {
  link.setPrefs({ events: { replies: false } });
  assert.equal(box.tell({ type: 'reply', id: 'c-2', text: 'hi' }), false);
  assert.equal(box.tell(result(1)), true);
  await box.idle();
  assert.equal(s.state.sent.length, 1);
}));

const asked = (o: { id?: string; source?: 'question' | 'plan' | 'permission'; who?: string; code?: string | null } = {}): RemoteNews => decisionNews(
  { id: o.id ?? 'abc', source: o.source ?? 'question', workerId: o.who ?? 'W-01', title: 'Which database?', detail: '', options: [{ label: 'Postgres' }, { label: 'SQLite' }], code: o.code ?? null },
  o.source === 'permission' ? [] : o.source === 'plan' ? [{ label: 'Approve plan', answer: 'allow' }, { label: 'Deny', answer: 'deny' }] : [{ label: 'Postgres', answer: 'Postgres' }, { label: 'SQLite', answer: 'SQLite' }],
);
/** The data asked()'s answers carry on their buttons. */
const dataOf = (id: string, answers = ['Postgres', 'SQLite']) => decisionButtons(id, answers.map((a) => ({ label: a, answer: a })), 'Which database?').flat().map((b) => b.data);
/** The data of a message's buttons: its answers only, or with `all` every button with data (3A's second row too). */
const keys = (m: { [k: string]: unknown }, all = false) => ((m.reply_markup as { inline_keyboard: { text: string; callback_data?: string }[][] } | undefined)?.inline_keyboard.flat().map((b) => b.callback_data ?? '') ?? [])
  .filter((d) => d && (all || d.startsWith('d:')));

test('remoteBridge: a question goes with its answers as buttons; answered, they come off and the answer is added', () => withOutbox(async (s, box) => {
  box.tell(asked());
  await box.idle();
  assert.deepEqual(keys(s.state.sent[0]), dataOf('abc'));
  box.settle('abc', 'Postgres');
  await box.idle();
  const e = s.state.edits[0];
  assert.equal(e.method, 'editMessageText');
  assert.equal(e.message_id, s.state.sent[0].message_id);
  assert.equal(e.html, '✅ <b>Which database?</b>\n<i>decided · W-01</i>\n→ <b>Postgres</b>');
  assert.deepEqual(e.reply_markup, { inline_keyboard: [] });
  box.settle('abc', 'Postgres');
  await box.idle();
  assert.equal(s.state.edits.length, 1, 'settled once');
}));

test('remoteBridge: two decisions with buttons from one Worker stay two messages', () => withOutbox(async (s, box) => {
  box.tell({ type: 'error', text: 'first' });
  box.tell(asked({ id: 'one' }));
  box.tell(asked({ id: 'two' }));
  await box.idle();
  assert.deepEqual(s.state.sent.slice(1).map((m) => keys(m)), [dataOf('one'), dataOf('two')]);
}));

test('remoteBridge: a decision settled before its message went is not sent', () => withOutbox(async (s, box) => {
  box.tell({ type: 'error', text: 'first' });
  box.tell(asked({ id: 'gone' }));
  box.settle('gone', null);
  await box.idle();
  assert.equal(s.state.sent.length, 1);
  assert.equal(s.state.edits.length, 0);
}));

test('remoteBridge: a decision settled while its message is on its way loses its buttons once it lands', async () => {
  let land = () => {};
  let started = false;
  const edits: [number, string | null][] = [];
  const ch = { ready: true, prefs: () => cleanTelegram(null).prefs,
    send: (_text: string) => { started = true; return new Promise<number>((r) => { land = () => r(9); }); },
    async edit(id: number, text: string | null) { edits.push([id, text]); } };
  const box = new Outbox(ch, { quiet: () => false, gapMs: 0 });
  box.tell(asked());
  while (!started) await new Promise((r) => setTimeout(r, 1));
  box.settle('abc', 'SQLite');
  land();
  await box.idle();
  assert.equal(edits.length, 1);
  assert.equal(edits[0][0], 9);
  assert.match(edits[0][1]!, /\n→ <b>SQLite<\/b>$/);
});

test('remoteBridge: a part refused after the first went is sent again from there, as plain text', async () => {
  const ch = fakeChannel((n) => (n === 1 ? new TelegramError('sendMessage', 'bad', 400, "can't parse entities", 0) : null));
  const box = new Outbox(ch, { quiet: () => false, gapMs: 0 });
  box.tell({ type: 'reply', id: 'c-1', text: Array.from({ length: 500 }, (_, i) => `line ${i} ${'w'.repeat(10)}`).join('\n') });
  await box.idle();
  assert.equal(ch.calls, 3);
  assert.equal(ch.sent.length, 2);
  assert.match(ch.sent[0], /^<blockquote expandable>line 0 [\s\S]*\n<i>1\/3<\/i>$/);
  assert.doesNotMatch(ch.sent[1], /line 0 |<|\d\/3$/);
  assert.match(ch.sent[1], /^line [1-9]\d+ w+\n[\s\S]*…$/);
  assert.ok(ch.sent[1].length <= 4096);
});

test('remoteBridge: a decision settled while its send fails is not sent again', async () => {
  let fail = (_e: Error) => {};
  let calls = 0;
  const edits: unknown[] = [];
  const ch = { ready: true, prefs: () => cleanTelegram(null).prefs,
    send: (_text: string) => { calls++; return new Promise<number>((_r, j) => { fail = j; }); },
    async edit(...a: unknown[]) { edits.push(a); } };
  const box = new Outbox(ch, { quiet: () => false, gapMs: 0 });
  box.tell(asked());
  while (!calls) await new Promise((r) => setTimeout(r, 1));
  box.settle('abc', 'SQLite');
  fail(new TelegramError('sendMessage', 'bad', 400, "can't parse entities", 0));
  await box.idle();
  assert.equal(calls, 1);
  assert.deepEqual(edits, []);
});

test('remoteBridge: only the latest decisions with buttons are kept track of', async () => {
  const ch = fakeChannel();
  const edits: number[] = [];
  ch.edit = async (id: number) => { edits.push(id); };
  const box = new Outbox(ch, { quiet: () => false, gapMs: 0 });
  for (let i = 0; i <= ASKED_MAX; i++) {
    box.tell(asked({ id: `q${i}` }));
    if (i % 20 === 19) await box.idle();
  }
  await box.idle();
  box.settle('q0', 'Postgres');
  box.settle(`q${ASKED_MAX}`, 'Postgres');
  await box.idle();
  assert.deepEqual(edits, [ASKED_MAX + 1]);
});

test('remoteBridge: a card with several questions changed by the Dispatcher keeps its step buttons (T-0605)', () => withOutbox(async (s, box) => {
  const { parts } = makeParts([{ key: 'A', question: 'Which database?', options: ['Postgres', 'SQLite'] }, { key: 'B', question: 'Which port?', options: ['80', '8080'] }]);
  const card = (detail: string, step = 0): RemoteNews => decisionNews({ id: 'abc', source: 'dispatcher', workerId: null, title: 'Two choices', detail, options: [], code: null, parts, step });
  box.tell(card('old'));
  await box.idle();
  const before = keys(s.state.sent[0], true);
  assert.deepEqual(before.slice(0, 2), ['q:abc:0:0', 'q:abc:0:1']);
  // The message remembers the question it shows, for a reply to it (T-0682).
  const id = s.state.edits.length + 1;
  assert.equal(box.steps.get(id), 'A');
  box.revise(card('new background'));
  await box.idle();
  assert.match(s.state.edits[0].text ?? '', /new background/);
  assert.deepEqual(keys(s.state.edits[0], true), before);
  // At the step it is on.
  box.revise(card('newer', 1));
  await box.idle();
  assert.deepEqual(keys(s.state.edits[1], true).slice(0, 2), ['q:abc:1:0', 'q:abc:1:1']);
  assert.equal(box.steps.get(id), 'B');
  box.revise(card('newest', 2));
  await box.idle();
  assert.equal(box.steps.get(id), '');
}));

test('remoteBridge: a question answered in words in the app shows them on the phone, cut when long, and keeps its buttons (T-0629)', () => withOutbox(async (s, box) => {
  const { parts } = makeParts([{ key: 'A', question: 'Which database?', options: ['Postgres', 'SQLite'] }, { key: 'B', question: 'Which port?', options: ['80', '8080'] }]);
  parts[0].answer = `The one we have,
not a new one ${'x'.repeat(400)}`;
  box.tell(decisionNews({ id: 'abc', source: 'dispatcher', workerId: null, title: 'Two choices', detail: '', options: [], code: null, parts, step: 1 }));
  await box.idle();
  const text = s.state.sent[0].text ?? '';
  assert.match(text, /✅ A Which database\?: The one we have, not a new one x+…/);
  assert.ok(text.length < 500, `${text.length} characters`);
  assert.deepEqual(keys(s.state.sent[0], true).slice(0, 2), ['q:abc:1:0', 'q:abc:1:1']);
}));

test('remoteBridge: a withdrawn decision says so in place of its buttons', () => withOutbox(async (s, box) => {
  box.tell(asked());
  await box.idle();
  box.settle('abc', null);
  await box.idle();
  assert.equal(s.state.edits[0].text, '⚪ Which database?\nWithdrawn · W-01');
}));

test('remoteBridge: a plan goes with its text and buttons at the summary level, its title only otherwise', () => withOutbox(async (s, box, link) => {
  box.tell(asked({ id: 'p1', source: 'plan', code: 'WHAT: add a cache\n1. Write it\n2. Test it' }));
  await box.idle();
  assert.match(s.state.sent[0].text, /Write it/);
  assert.deepEqual(keys(s.state.sent[0]), dataOf('p1', ['allow', 'deny']));
  link.setPrefs({ level: 'title' });
  box.tell(asked({ id: 'p2', source: 'plan', code: 'WHAT: other\n1. Secret step' }));
  await box.idle();
  assert.doesNotMatch(s.state.sent[1].text, /Secret step/);
  assert.deepEqual(keys(s.state.sent[1]), []);
}));

test('remoteBridge: with answers off a decision goes without answer buttons; a permission never has any', () => withOutbox(async (s, box, link) => {
  box.tell(asked({ id: 'perm', source: 'permission' }));
  link.setPrefs({ buttons: false });
  box.tell(asked({ id: 'q', who: 'W-02' }));
  await box.idle();
  assert.deepEqual(s.state.sent.map((m) => keys(m)), [[], []]);
  assert.deepEqual(s.state.sent.map((m) => keys(m, true)), [['o:d:perm'], ['o:d:q']]);
}));

const replyTo = (m: { [k: string]: unknown }) => (m.reply_parameters as { message_id: number } | undefined)?.message_id;

test('remoteBridge: a task reads as one thread: its later news replies to its first message', () => withOutbox(async (s, box) => {
  box.tell({ ...asked({ id: 'q7' }), task: 'T-7' } as RemoteNews);
  box.tell(result(7));
  box.tell({ type: 'pr', task: 'T-7', title: 'Task 7', merged: true, prUrl: null });
  box.tell(result(8));
  await box.idle();
  const [first, done, merged, other] = s.state.sent;
  assert.equal(replyTo(first), undefined);
  assert.equal(replyTo(done), first.message_id);
  assert.equal(replyTo(merged), first.message_id);
  assert.equal(replyTo(other), undefined);
  assert.deepEqual(done.reply_parameters, { message_id: first.message_id, allow_sending_without_reply: true });
}));

test('remoteBridge: a Dispatcher answer replies to the phone message that started the turn, with the decisions waiting', () => withOutbox(async (s, box) => {
  box.replyHint = 77;
  box.waiting = () => 2;
  box.tell({ type: 'reply', id: 'c-1', text: 'Two Workers are busy.' });
  await box.idle();
  assert.equal(replyTo(s.state.sent[0]), 77);
  assert.deepEqual(keys(s.state.sent[0], true), ['c:inbox']);
}));

test('remoteBridge: an answer carries its suggested replies until they are closed, also while it is on its way (T-0871)', () => withOutbox(async (s, box, link) => {
  box.tell({ type: 'reply', id: 'c-1', text: 'Log in, please.', replies: ['Logged in', 'Later'] });
  await box.idle();
  assert.deepEqual(keys(s.state.sent[0], true), ['s:c-1:0', 's:c-1:1']);
  box.closeReplies('c-1');
  await box.idle();
  assert.deepEqual(s.state.edits.map((e) => e.message_id), [s.state.sent[0].message_id]);
  // Closed right after it was told: it ends without buttons, whether it was still waiting or on its way.
  for (const id of ['c-2', 'c-3']) box.tell({ type: 'reply', id, text: `Question ${id}`, replies: ['Yes'] });
  box.closeReplies('c-2');
  box.closeReplies('c-3');
  await box.idle();
  for (const m of s.state.sent.slice(1)) assert.ok(!keys(m, true).length || s.state.edits.some((e) => e.message_id === m.message_id), m.text);
  link.setPrefs({ requests: false });
  box.tell({ type: 'reply', id: 'c-4', text: 'Again?', replies: ['Yes'] });
  await box.idle();
  assert.equal(s.state.sent.at(-1)!.reply_markup, undefined, 'none while messages from the phone are off');
}));

test('remoteBridge: a write prompt opens the reply box and a reply to it finds its ref', () => withOutbox(async (s, box) => {
  box.prompt('💬 <b>Follow up</b>', 'T-3');
  await box.idle();
  const m = s.state.sent[0];
  assert.deepEqual(m.reply_markup, { force_reply: true });
  assert.equal(m.disable_notification, true);
  assert.equal(box.sent.get(m.message_id), 'T-3');
}));

test('remoteBridge: Refresh draws a message again with its buttons, as often as it is pressed', () => withOutbox(async (s, box) => {
  box.answer('📊 <b>Status</b>');
  await box.idle();
  const id = s.state.sent[0].message_id;
  const b = [[{ text: '🔄 Refresh', data: 'c:refresh' }]];
  box.redraw(id, '📊 <b>Status</b>\n1', b);
  await box.idle();
  box.redraw(id, '📊 <b>Status</b>\n2', b);
  await box.idle();
  assert.deepEqual(s.state.edits.map((e) => [e.method, e.message_id, e.text]), [['editMessageText', id, '📊 Status\n1'], ['editMessageText', id, '📊 Status\n2']]);
  assert.deepEqual(s.state.edits[1].reply_markup, { inline_keyboard: [[{ text: '🔄 Refresh', callback_data: 'c:refresh' }]] });
}));

test('remoteBridge: a decision asked for again twice comes once, and as it is now when it changed meanwhile (T-0605)', () => withOutbox(async (s, box) => {
  const card = (title: string) => decisionNews({ id: 'abc', source: 'dispatcher', workerId: null, title, detail: '', options: [{ label: 'A' }], code: null }, [{ label: 'A', answer: 'A' }]);
  box.tell(card('Old title'));
  await box.idle();
  // Something else is on its way, so the card asked for waits.
  box.tell(result());
  assert.equal(box.tell(card('Old title'), { again: true }), true);
  assert.equal(box.tell(card('Old title'), { again: true }), true);
  box.revise(card('New title'));
  await box.idle();
  assert.deepEqual(s.state.sent.map((m) => m.text.split('\n')[0]), ['🟡 Old title', '✅ Task 1', '🟡 New title']);
}));

test('remoteBridge: a decision asked for again goes even with its kind off, and the card before loses its buttons', () => withOutbox(async (s, box, link) => {
  box.tell(asked());
  await box.idle();
  const before = s.state.sent[0].message_id;
  link.setPrefs({ events: { decisions: false } });
  assert.equal(box.tell(asked()), false);
  assert.equal(box.tell(asked(), { again: true }), true);
  await box.idle();
  assert.equal(s.state.sent.length, 2);
  assert.deepEqual(keys(s.state.sent[1]), dataOf('abc'));
  assert.deepEqual(s.state.edits.map((e) => [e.method, e.message_id]), [['editMessageReplyMarkup', before]]);
  // Answered now, the new card is the one that says so.
  box.settle('abc', 'Postgres');
  await box.idle();
  assert.equal(s.state.edits[1].message_id, s.state.sent[1].message_id);
}));

test('remoteBridge: a note sent now resolves once it went, whatever kinds are on, and false while unpaired', () => withOutbox(async (s, box, link) => {
  link.setPrefs({ events: { results: false, replies: false, errors: false, prs: false, decisions: false } });
  assert.equal(await box.sendNow('🌙 Going to sleep.'), true);
  assert.equal(s.state.sent.at(-1)?.text, '🌙 Going to sleep.');
  await link.disconnect();
  assert.equal(await box.sendNow('again'), false);
}));

test('remoteBridge: a note sent now resolves false once Telegram gives it up', () => withOutbox(async (s, box) => {
  s.failNext('sendMessage', 500, 'Internal Server Error', {}, 5);
  assert.equal(await box.sendNow('🌙 Going to sleep.'), false);
  assert.equal(s.state.sent.length, 0);
}));

test('remoteBridge: a note sent now goes before the news still waiting', () => withOutbox(async (s, box) => {
  box.tell(result(1));
  box.tell(result(2));
  assert.equal(await box.sendNow('🌙 Sleep'), true);
  await box.idle();
  assert.equal(s.state.sent.findIndex((m) => m.text.includes('Sleep')), 1);
}));

test('remoteBridge: a note sent now resolves false when Telegram is cut off while it waits', () => withOutbox(async (s, box, link) => {
  const p = box.sendNow('🌙 Going to sleep.');
  await link.disconnect();
  box.clear();
  assert.equal(await p, false);
}));

/** A channel that takes files: `upload` decides what each sendFiles does, `files` keeps the names that went. */
function fileChannel(upload: () => Error | null = () => null) {
  const ch = { ...fakeChannel(), files: [] as string[], replies: [] as (number | undefined)[],
    async send(text: string, o?: { replyTo?: number }) { ch.sent.push(text); ch.replies.push(o?.replyTo); return ch.sent.length; },
    async sendFiles(files: readonly UploadFile[]) { const e = upload(); if (e) throw e; ch.files.push(...files.map((f) => f.name)); return files.map((_, i) => 100 + i); } };
  return ch;
}
const doc = (name: string): AttachFile => ({ path: `/w/${name}`, name, kind: 'doc', size: 10 });
const load = async (files: readonly AttachFile[]): Promise<UploadFile[]> => files.filter((f) => !f.name.startsWith('unread')).map((f) => ({ path: f.path, name: f.name, kind: f.kind, bytes: new Uint8Array(1) }));
const told = (box: Outbox) => { const l: { skipped: Skipped[]; about?: string }[] = []; box.onUnsent = (skipped, about) => { l.push({ skipped: [...skipped], about }); }; return l; };

test('remoteBridge: a result names the files that do not go under its text, and the Dispatcher is told', async () => {
  const ch = fileChannel();
  const pick: AttachPick = { files: [doc('report.md')], skipped: [{ path: '/w/Setup.exe', why: 'tooBig' }, { path: '/w/.env', why: 'secret' }] };
  const box = new Outbox(ch, { quiet: () => false, gapMs: 0, attach: () => pick, load });
  const notes = told(box);
  box.tell(result(1, { files: ['/w/report.md', '/w/Setup.exe', '/w/.env'] }));
  await box.idle();
  assert.equal(ch.sent.length, 1);
  assert.equal(ch.sent[0].split('\n').pop(), '📎 <i>Not sent: Setup.exe (over 50 MB), 1 file(s) (may hold secrets)</i>');
  assert.deepEqual(ch.files, ['report.md']);
  assert.deepEqual(notes, [{ skipped: pick.skipped, about: 'T-1' }]);
});

test('remoteBridge: a result whose files all go says nothing more, and nothing at the title level', async () => {
  const ch = fileChannel();
  const box = new Outbox(ch, { quiet: () => false, gapMs: 0, attach: () => ({ files: [doc('report.md')], skipped: [] }), load });
  const notes = told(box);
  box.tell(result(1, { files: ['/w/report.md'] }));
  await box.idle();
  assert.doesNotMatch(ch.sent.join('\n'), /Not sent/);
  const title = fileChannel();
  title.prefs = () => ({ ...cleanTelegram(null).prefs, level: 'title' as const });
  const box2 = new Outbox(title, { quiet: () => false, gapMs: 0, attach: () => ({ files: [], skipped: [{ path: '/w/Setup.exe', why: 'tooBig' }] }), load });
  const notes2 = told(box2);
  box2.tell(result(2, { files: ['/w/Setup.exe'] }));
  await box2.idle();
  assert.doesNotMatch(title.sent.join('\n'), /Not sent/);
  assert.deepEqual([notes, notes2], [[], []]);
});

test('remoteBridge: a file that cannot be read or whose upload fails is named in a reply to its message', async () => {
  const ch = fileChannel(() => new TelegramError('sendDocument', 'bad', 400, 'Bad Request', 0));
  const box = new Outbox(ch, { quiet: () => false, gapMs: 0, attach: () => ({ files: [doc('report.md'), doc('unread.pdf')], skipped: [] }), load });
  const notes = told(box);
  box.tell(result(1, { files: ['/w/report.md', '/w/unread.pdf'] }));
  await box.idle();
  assert.deepEqual(ch.files, []);
  assert.equal(ch.sent.length, 2);
  assert.doesNotMatch(ch.sent[0], /Not sent/);
  assert.equal(ch.sent[1], '📎 <i>Not sent: report.md (upload failed), unread.pdf (upload failed)</i>');
  assert.equal(ch.replies[1], 1);
  assert.deepEqual(notes, [{ skipped: [{ path: '/w/report.md', why: 'failed' }, { path: '/w/unread.pdf', why: 'failed' }], about: 'T-1' }]);
});

test('remoteBridge: only the file that could not be read is named when the others went', async () => {
  const ch = fileChannel();
  const box = new Outbox(ch, { quiet: () => false, gapMs: 0, attach: () => ({ files: [doc('report.md'), doc('unread.pdf')], skipped: [] }), load });
  box.tell(result(1, { files: ['/w/report.md', '/w/unread.pdf'] }));
  await box.idle();
  assert.deepEqual(ch.files, ['report.md']);
  assert.equal(ch.sent[1], '📎 <i>Not sent: unread.pdf (upload failed)</i>');
});

test('remoteBridge: a note answers with the files that do not go, and says so under its text', async () => {
  const ch = fileChannel();
  const skipped: Skipped[] = [{ path: '/w/gone.png', why: 'missing' }];
  const box = new Outbox(ch, { quiet: () => false, gapMs: 0, attach: () => ({ files: [], skipped }), load });
  const notes = told(box);
  assert.deepEqual(box.note('Look at this', ['/w/gone.png']), { phone: true, skipped });
  await box.idle();
  assert.equal(ch.sent[0], 'Look at this\n📎 <i>Not sent: gone.png (no such file)</i>');
  assert.deepEqual(notes, [], 'its answer tells the Dispatcher: no second line');
});

test('remoteBridge: files that wait out a 429 and then go are not called unsent', async () => {
  let n = 0;
  const ch = fileChannel(() => (n++ === 0 ? new TelegramError('sendDocument', 'rate', 429, 'Too Many Requests', 0) : null));
  const box = new Outbox(ch, { quiet: () => false, gapMs: 0, attach: () => ({ files: [doc('report.md')], skipped: [] }), load });
  const notes = told(box);
  box.tell(result(1, { files: ['/w/report.md'] }));
  await box.idle();
  assert.deepEqual(ch.files, ['report.md']);
  assert.equal(ch.sent.length, 1);
  assert.deepEqual(notes, []);
});

test('remoteBridge: files lost when the bot is cut off are still told to the Dispatcher', async () => {
  const ch = fileChannel(() => new TelegramError('sendDocument', 'auth', 401, 'Unauthorized', 0));
  const box = new Outbox(ch, { quiet: () => false, gapMs: 0, attach: () => ({ files: [doc('report.md')], skipped: [] }), load });
  const notes = told(box);
  box.tell(result(1, { files: ['/w/report.md'] }));
  await box.idle();
  assert.equal(ch.sent.length, 1);
  assert.deepEqual(notes, [{ skipped: [{ path: '/w/report.md', why: 'failed' }], about: 'T-1' }]);
});

test('remoteBridge: a path that is gone, or is a folder, is left out as missing', () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'files-'));
  const gone = path.join(dir, 'gone.png');
  assert.deepEqual(planAttachments([gone, dir]), { files: [], skipped: [{ path: gone, why: 'missing' }, { path: dir, why: 'missing' }] });
  assert.deepEqual(planAttachments([]), { files: [], skipped: [] });
});

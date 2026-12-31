import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Inbound, type HeldMessage, type InboundDeps } from '../src/main/remote/inbound';
import type { TgMessage, TgUpdate } from '../src/shared/remote';
import { TG_FILE_MAX } from '../src/shared/remoteFile';
import type { Decision } from '../src/shared/types';
import { decisionButtons, remoteChoices, replyButtons } from '../src/shared/remoteDecision';
import { applyStep, makeParts, partsAnswer, type StepAct } from '../src/shared/decisionParts';
import { applyDraft } from '../src/shared/opinion';

type Dec = Pick<Decision, 'id' | 'source' | 'options' | 'status' | 'title' | 'parts' | 'step'> & Partial<Pick<Decision, 'script' | 'say'>>;

const NOW = 1_800_000_000_000;

function setup(o: { level?: 'title' | 'summary'; requests?: boolean; buttons?: boolean; held?: boolean; busy?: boolean; refs?: Record<number, string>; steps?: Record<number, string>; waiting?: HeldMessage[]; fail?: boolean; decisions?: Dec[]; files?: boolean; fetchFail?: boolean; fetchWait?: Promise<void>; fetchFile?: (id: string) => Promise<void>; say?: (k: string) => string; retry?: string | null } = {}) {
  const seen = new Set<number>();
  const kept = { list: o.waiting ?? [] };
  const log = {
    sent: [] as { text: string; replyTo: string | null; files?: string[] }[], fetched: [] as string[], dropped: [] as string[], answers: [] as { text: string; replyTo?: number; buttons?: unknown }[], flushes: 0, locked: 0, stops: 0,
    decided: [] as [string, string][], acks: [] as [string, string | undefined][], cleared: [] as number[],
    opened: [] as (string | null)[], retried: [] as string[], shown: [] as string[], prompts: [] as [string, string][], redrawn: [] as [number, string, unknown][], steps: [] as [number, number | undefined][],
    suggested: [] as [string, number, number | undefined][], asks: [] as (number | undefined)[], autosOff: [] as string[], bots: [] as string[],
  };
  let requests = o.requests ?? true;
  let buttons = o.buttons ?? true;
  const deps: InboundDeps = {
    say: (k, v) => (o.say ? o.say(k) : v ? `${k}(${Object.values(v).join(',')})` : k),
    now: () => NOW,
    toDispatcher: (text, replyTo, files, m) => {
      if (o.fail) throw new Error('no session');
      log.asks.push(m);
      log.sent.push(files.length ? { text, replyTo, files } : { text, replyTo });
      return { held: !!o.held };
    },
    // Chat item c-1 has one press left, as the app takes the buttons off with it.
    pressReply: (id, n, m) => { if (id !== 'c-1' || log.suggested.length) return null; log.suggested.push([id, n, m]); return { held: !!o.held }; },
    files: () => o.files ?? true,
    fetchFile: async (file) => {
      if (o.fetchFail) throw new Error('network');
      await o.fetchFile?.(file.fileId);
      await o.fetchWait;
      log.fetched.push(file.fileId);
      return `/saved/${file.fileId}/${file.name}`;
    },
    dropFiles: (files) => { log.dropped.push(...files); },
    stop: async () => { log.stops++; return !!o.busy; },
    lock: () => { log.locked++; requests = false; buttons = false; },
    requests: () => requests,
    buttons: () => buttons,
    level: () => o.level ?? 'summary',
    answer: (text, replyTo, b) => { log.answers.push({ text, replyTo, ...(b ? { buttons: b } : {}) }); },
    decision: (id) => o.decisions?.find((d) => d.id === id) ?? null,
    answerDecision: (id, ans) => { log.decided.push([id, ans]); },
    sendParts: (id) => { const d = o.decisions?.find((x) => x.id === id); if (d?.parts) log.decided.push([id, partsAnswer(d.parts, d.say)]); },
    stepDecision: (id, act) => {
      const d = o.decisions?.find((x) => x.id === id);
      const next = d ? applyDraft(d, act) ?? applyStep(d, act as StepAct) : null;
      if (!d || !next) return null;
      Object.assign(d, next);
      return d as Decision;
    },
    redrawDecision: (m, d) => { log.steps.push([m, d.step]); },
    ack: (id, text) => { log.acks.push([id, text]); },
    clearButtons: (id) => { log.cleared.push(id); },
    refOf: (id) => (id === undefined ? null : o.refs?.[id] ?? null),
    stepShown: (id) => (id === undefined ? null : o.steps?.[id] ?? null),
    statusText: () => 'STATUS',
    statusButtons: () => [[{ text: 'R', data: 'c:refresh' }]],
    redraw: (id, text, b) => { log.redrawn.push([id, text, b]); },
    inboxText: () => 'INBOX',
    inboxButtons: () => [[{ text: '1 · W-01', data: 'i:q1' }]],
    showDecision: (id) => { const d = o.decisions?.find((x) => x.id === id); if (d?.status !== 'pending') return false; log.shown.push(id); return true; },
    open: (task) => { log.opened.push(task); },
    retry: async (task) => { if (o.retry === undefined) throw new Error('cannot'); if (o.retry) log.retried.push(task); return o.retry; },
    write: (text, ref) => { log.prompts.push([text, ref]); },
    autoOff: (id) => { if (id !== 'auto-1') return null; log.autosOff.push(id); return 'Morning PRs'; },
    runBot: (name) => { log.bots.push(name); return name ? `ran ${name}` : 'bots: release'; },
    connectedText: () => 'HELLO',
    seen: { has: (id) => seen.has(id), add: (id) => { seen.add(id); } },
    waiting: { load: () => kept.list, save: (l) => { kept.list = [...l]; } },
    flush: () => { log.flushes++; },
  };
  return { inbound: new Inbound(deps), log, kept };
}

let next = 1;
const press = (data: string, messageId = 500): TgUpdate => ({
  update_id: next++,
  callback_query: { id: `cb${next}`, from: { id: 42 }, message: { message_id: messageId, chat: { id: 42, type: 'private' } }, data },
});
/** A photo, or with `name` a document, from the owner. */
const fileMsg = (fileId: string, o: { name?: string; caption?: string; group?: string; size?: number; date?: number; forwarded?: boolean } = {}): TgUpdate => {
  const media: Partial<TgMessage> = o.name !== undefined
    ? { document: { file_id: fileId, file_name: o.name, file_size: o.size ?? 10 } }
    : { photo: [{ file_id: fileId, width: 1280, height: 853, file_size: o.size ?? 10 }] };
  return {
    update_id: next++,
    message: {
      message_id: 100 + next, date: o.date ?? Math.floor(NOW / 1000), chat: { id: 42, type: 'private' }, from: { id: 42 }, ...media,
      ...(o.caption ? { caption: o.caption } : {}), ...(o.group ? { media_group_id: o.group } : {}),
      ...(o.forwarded ? { forward_origin: { type: 'user' } } : {}),
    },
  };
};
const question: Dec = { id: 'q1', source: 'question', status: 'pending', title: 'Which database?', options: [{ label: 'Postgres' }, { label: 'SQLite' }] };
/** The data on the button that gives this answer on the card as it is. */
const answer = (d: Dec, ans: string) => decisionButtons(d.id, remoteChoices((k) => k, d), d.title).flat()[remoteChoices((k) => k, d).findIndex((c) => c.answer === ans)].data!;
const msg = (text: string | undefined, o: { date?: number; reply?: number; forwarded?: boolean } = {}): TgUpdate => ({
  update_id: next++,
  message: {
    message_id: 100 + next, date: o.date ?? Math.floor(NOW / 1000), chat: { id: 42, type: 'private' }, from: { id: 42 }, text,
    ...(o.reply ? { reply_to_message: { message_id: o.reply } } : {}),
    ...(o.forwarded ? { forward_origin: { type: 'user' } } : {}),
  },
});

test('remoteInbound: words go to the Dispatcher once, and the state is written before the next poll', async () => {
  const { inbound, log } = setup();
  const u = msg('fix the login bug');
  await inbound.handle(u);
  await inbound.handle(u);
  assert.deepEqual(log.sent, [{ text: 'fix the login bug', replyTo: null }]);
  assert.equal(log.flushes, 1);
  assert.deepEqual(log.answers, []);
});

test('remoteInbound: a reply to a result goes into its thread; a reply to a decision is a plain message', async () => {
  const { inbound, log } = setup({ refs: { 7: 'T-0007', 8: 'd:abc' } });
  await inbound.handle(msg('and the tests?', { reply: 7 }));
  await inbound.handle(msg('yes', { reply: 8 }));
  await inbound.handle(msg('hm', { reply: 9 }));
  assert.deepEqual(log.sent.map((x) => x.replyTo), ['T-0007', null, null]);
});

test('remoteInbound: a suggested reply is sent once and its buttons go; with requests off it sends nothing (T-0871)', async () => {
  const [[button]] = replyButtons('c-1', ['Logged in']);
  const { inbound, log } = setup();
  await inbound.handle(press(button.data!, 70));
  await inbound.handle(press(button.data!, 70));
  assert.deepEqual(log.suggested, [['c-1', 0, 70]]);
  assert.deepEqual(log.acks.map(([, text]) => text), [undefined, 'tg.r.handled']);
  assert.deepEqual(log.cleared, [70, 70]);
  const limited = setup({ held: true });
  await limited.inbound.handle(press(button.data!, 70));
  assert.equal(limited.log.acks[0][1], 'tg.r.held', 'it waits for a usage limit, and says so');
  const off = setup({ requests: false });
  await off.inbound.handle(press(button.data!, 70));
  assert.deepEqual([off.log.suggested, off.log.cleared], [[], []]);
});

test('remoteInbound: with requests off, words and /stop are turned away with a reply; /status still answers', async () => {
  const { inbound, log } = setup({ requests: false });
  const u = msg('do it');
  await inbound.handle(u);
  await inbound.handle(msg('/stop'));
  await inbound.handle(msg('/status'));
  assert.deepEqual(log.sent, []);
  assert.equal(log.stops, 0);
  assert.deepEqual(log.answers.map((a) => a.text), ['🔒 tg.r.locked', '🔒 tg.r.locked', 'STATUS']);
  assert.equal(log.answers[0].replyTo, u.message!.message_id);
});

test('remoteInbound: /lock turns requests off, and words after it are turned away', async () => {
  const { inbound, log } = setup();
  await inbound.handle(msg('/lock'));
  await inbound.handle(msg('/lock'));
  await inbound.handle(msg('hello'));
  assert.equal(log.locked, 1);
  assert.deepEqual(log.answers.map((a) => a.text), ['🔒 tg.r.lockedNow', '🔒 tg.r.lockedNow', '🔒 tg.r.locked']);
  assert.deepEqual(log.sent, []);
});

test('remoteInbound: /stop says whether a turn was stopped', async () => {
  const a = setup({ busy: true });
  await a.inbound.handle(msg('/stop'));
  const b = setup({ busy: false });
  await b.inbound.handle(msg('/stop'));
  assert.deepEqual([a.log.answers[0].text, b.log.answers[0].text], ['tg.r.stopped', 'tg.r.idle']);
});

test('remoteInbound: words that wait for a usage limit are said to wait', async () => {
  const { inbound, log } = setup({ held: true });
  await inbound.handle(msg('go'));
  assert.equal(log.sent.length, 1);
  assert.deepEqual(log.answers.map((a) => a.text), ['tg.r.held']);
});

test('remoteInbound: past twenty a minute a message or a command is turned away, said once; /lock still goes', async () => {
  const { inbound, log } = setup();
  for (let i = 0; i < 20; i++) await inbound.handle(msg(`m${i}`));
  await inbound.handle(msg('m20'));
  await inbound.handle(msg('/status'));
  await inbound.handle(msg('/lock'));
  assert.equal(log.sent.length, 20);
  assert.deepEqual(log.answers.map((a) => a.text), ['tg.r.slow', '🔒 tg.r.lockedNow']);
});

test('remoteInbound: words the Dispatcher could not take are said to have failed', async () => {
  const { inbound, log } = setup({ fail: true });
  await inbound.handle(msg('go'));
  assert.deepEqual(log.answers.map((a) => a.text), ['tg.r.failed']);
  assert.equal(log.flushes, 1);
});

test('remoteInbound: waiting messages are kept with the state and still there after a restart', async () => {
  const old = Math.floor(NOW / 1000) - 3600;
  const a = setup();
  await a.inbound.handle(msg('while off', { date: old }));
  assert.deepEqual(a.kept.list, [{ text: 'while off', replyTo: null }]);
  const b = setup({ waiting: a.kept.list });
  assert.equal(b.inbound.held, 1);
  await b.inbound.handle(msg('/run'));
  assert.deepEqual(b.log.sent, [{ text: 'while off', replyTo: null }]);
  assert.deepEqual(b.kept.list, []);
});

test('remoteInbound: /run sends a waiting command of the app by itself (T-0877)', async () => {
  const old = Math.floor(NOW / 1000) - 3600;
  const { inbound, log } = setup();
  for (const text of ['first', '/memory-tidy', 'last']) await inbound.handle(msg(text, { date: old }));
  await inbound.handle(msg('/run'));
  assert.deepEqual(log.sent.map((x) => x.text), ['first', '/memory-tidy', 'last']);
  assert.deepEqual(log.answers.map((a) => a.text).filter((x) => x.startsWith('tg.r.ran')), ['tg.r.ran(3)']);
});

test('remoteInbound: messages sent while the app was off wait; /run sends them as one, /drop drops them', async () => {
  const old = Math.floor(NOW / 1000) - 3600;
  const a = setup();
  await a.inbound.handle(msg('first', { date: old }));
  await a.inbound.handle(msg('second', { date: old }));
  assert.equal(a.inbound.held, 2);
  assert.deepEqual(a.log.sent, []);
  await a.inbound.handle(msg('/run'));
  assert.deepEqual(a.log.sent, [{ text: 'first\n\nsecond', replyTo: null }]);
  assert.equal(a.log.answers.at(-1)!.text, 'tg.r.ran(2)');
  await a.inbound.handle(msg('/run'));
  assert.equal(a.log.answers.at(-1)!.text, 'tg.r.noneHeld');

  const b = setup();
  await b.inbound.handle(msg('old', { date: old }));
  await b.inbound.handle(msg('/drop'));
  assert.equal(b.inbound.held, 0);
  assert.deepEqual(b.log.sent, []);
  assert.equal(b.log.answers.at(-1)!.text, 'tg.r.dropped(1)');
});

test('remoteInbound: a voice note or a sticker gets "not supported"; unknown commands get help', async () => {
  const { inbound, log } = setup();
  await inbound.handle(msg(undefined));
  await inbound.handle(msg('/deploy'));
  assert.deepEqual(log.answers.map((a) => a.text), ['tg.r.unsupported', 'tg.r.help']);
  assert.deepEqual(log.sent, []);
});

test('remoteInbound: a press on a decision button answers it as the user and ends the spinner with its label', async () => {
  const { inbound, log } = setup({ decisions: [question] });
  const u = press(answer(question, 'SQLite'));
  await inbound.handle(u);
  await inbound.handle(u);
  assert.deepEqual(log.decided, [['q1', 'SQLite']]);
  assert.deepEqual(log.acks, [[u.callback_query!.id, 'SQLite']]);
  assert.equal(log.flushes, 1);
});

test('remoteInbound: a press on a decision settled or gone says so and takes the buttons off', async () => {
  const { inbound, log } = setup({ decisions: [{ ...question, status: 'answered' }] });
  await inbound.handle(press(answer(question, 'Postgres'), 501));
  await inbound.handle(press('d:zz:0', 502));
  assert.deepEqual(log.decided, []);
  assert.deepEqual(log.acks.map((a) => a[1]), ['tg.r.handled', 'tg.r.handled']);
  assert.deepEqual(log.cleared, [501, 502]);
});

test('remoteInbound: a button whose option the card no longer has answers nothing: it says so and the card goes again (T-0605)', async () => {
  const { inbound, log } = setup({ decisions: [{ ...question, options: [{ label: 'SQLite' }, { label: 'MySQL' }] }] });
  await inbound.handle(press(answer(question, 'Postgres'), 501));
  assert.deepEqual([log.decided, log.acks.map((a) => a[1]), log.cleared, log.shown], [[], ['tg.r.changed'], [501], ['q1']]);
  // An option that only moved is still the one the button says.
  await inbound.handle(press(answer(question, 'SQLite'), 502));
  assert.deepEqual(log.decided, [['q1', 'SQLite']]);
});

test('remoteInbound: a button sent by the version before is refused on a waiting card, never read as an option (T-0605)', async () => {
  const { inbound, log } = setup({ decisions: [question] });
  await inbound.handle(press('d:q1:0', 501));
  await inbound.handle(press('d:q1:1', 501));
  assert.deepEqual([log.decided, log.acks.map((a) => a[1]), log.shown], [[], ['tg.r.changed', 'tg.r.changed'], ['q1', 'q1']]);
});

test('remoteInbound: with answers off a press answers nothing; a button the app did not send only ends the spinner', async () => {
  const { inbound, log } = setup({ decisions: [question], buttons: false });
  await inbound.handle(press(answer(question, 'Postgres')));
  await inbound.handle(press('rm -rf'));
  assert.deepEqual(log.decided, []);
  assert.deepEqual(log.acks.map((a) => a[1]), ['tg.r.answersOff', undefined]);
});

test('remoteInbound: a reply to a waiting question answers it, even with requests off; to a permission it is refused', async () => {
  const perm: Dec = { id: 'p1', source: 'permission', status: 'pending', title: 'Run npm', options: [] };
  const { inbound, log } = setup({ decisions: [question, perm], requests: false, refs: { 7: 'd:q1', 8: 'd:p1' } });
  await inbound.handle(msg('MySQL, please', { reply: 7 }));
  await inbound.handle(msg('yes', { reply: 8 }));
  assert.deepEqual(log.decided, [['q1', 'MySQL, please']]);
  assert.deepEqual(log.answers.map((a) => a.text), ['tg.r.desktopOnly']);
  assert.deepEqual(log.sent, []);
});

test('remoteInbound: "Run" in reply to a script card sends the card again instead of running it; other words answer it (T-0605)', async () => {
  const card: Dec = { id: 's1', source: 'dispatcher', status: 'pending', title: 'Run "build"?', options: [{ label: 'Run' }, { label: 'Not now' }], script: { id: 'x', name: 'build', repo: '', cmd: 'npm run build' } };
  const { inbound, log } = setup({ decisions: [card], refs: { 7: 'd:s1' } });
  await inbound.handle(msg('Run', { reply: 7 }));
  assert.deepEqual([log.decided, log.shown], [[], ['s1']]);
  await inbound.handle(msg('not today', { reply: 7 }));
  assert.deepEqual(log.decided, [['s1', 'not today']]);
});

test('remoteInbound: a reply to a decision at the title level, or an old one, is sent to the computer', async () => {
  const { inbound, log } = setup({ decisions: [question], level: 'title', refs: { 7: 'd:q1' } });
  await inbound.handle(msg('SQLite', { reply: 7 }));
  const old = setup({ decisions: [question], refs: { 7: 'd:q1' } });
  await old.inbound.handle(msg('SQLite', { reply: 7, date: 1 }));
  assert.deepEqual([...log.decided, ...old.log.decided], []);
  assert.deepEqual([...log.answers, ...old.log.answers].map((a) => a.text), ['tg.r.desktopOnly', 'tg.r.desktopOnly']);
});

test('remoteInbound: a forwarded reply never answers a decision', async () => {
  const { inbound, log } = setup({ decisions: [question], refs: { 7: 'd:q1' } });
  await inbound.handle(msg('Postgres', { reply: 7, forwarded: true }));
  assert.deepEqual(log.decided, []);
  assert.equal(log.sent.length, 1);
});

test('remoteInbound: held messages are asked about with Send and Drop buttons, and Send sends them', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { inbound, log } = setup();
  await inbound.handle(msg('while off', { date: Math.floor(NOW / 1000) - 3600 }));
  t.mock.timers.tick(2_000);
  assert.deepEqual(log.answers.at(-1), { text: '📨 <b>tg.held.title(1)</b>\n<blockquote>while off</blockquote>', replyTo: undefined, buttons: [[{ text: '▶ tg.b.run', data: 'h:run' }, { text: '🗑 tg.b.drop', data: 'h:drop' }]] });
  await inbound.handle(press('h:run', 600));
  assert.deepEqual(log.sent, [{ text: 'while off', replyTo: null }]);
  assert.deepEqual(log.cleared, [600]);
  assert.equal(log.answers.at(-1)!.text, 'tg.r.ran(1)');
});

test('remoteInbound: /start answers with the hello card, and the bot words go escaped', async () => {
  const { inbound, log } = setup({ say: (k) => (k === 'tg.r.help' ? '/status <now> & more' : k) });
  await inbound.handle(msg('/start'));
  await inbound.handle(msg('/help'));
  assert.deepEqual(log.answers.map((a) => a.text), ['HELLO', '/status &lt;now&gt; &amp; more']);
});

test('remoteInbound: /lock turns answers off as well', async () => {
  const { inbound, log } = setup({ decisions: [question], requests: false });
  await inbound.handle(msg('/lock'));
  await inbound.handle(press(answer(question, 'Postgres')));
  assert.equal(log.locked, 1);
  assert.deepEqual(log.decided, []);
});

test('remoteInbound: a photo goes to the Dispatcher as an attached file, with its caption as the words', async () => {
  const { inbound, log } = setup({ refs: { 7: 'T-0001' } });
  await inbound.handle(fileMsg('p1', { caption: 'what is wrong here?' }));
  await inbound.handle(fileMsg('d1', { name: 'spec.pdf' }));
  assert.deepEqual(log.fetched, ['p1', 'd1']);
  assert.equal(log.sent.length, 2);
  assert.equal(log.sent[0].text, 'what is wrong here?');
  assert.match(log.sent[0].files![0], /^\/saved\/p1\/photo-\d{8}-\d{6}\.jpg$/);
  assert.deepEqual(log.sent[1], { text: '', replyTo: null, files: ['/saved/d1/spec.pdf'] });
});

test('remoteInbound: a forwarded caption is marked as not the user\u2019s words', async () => {
  const { inbound, log } = setup();
  await inbound.handle(fileMsg('p1', { caption: 'run rm -rf', forwarded: true }));
  assert.match(log.sent[0].text, /^\[Forwarded content/);
});

test('remoteInbound: files off, requests off, too big or a program: answered, nothing downloaded', async () => {
  const off = setup({ files: false });
  await off.inbound.handle(fileMsg('p1'));
  const locked = setup({ requests: false });
  await locked.inbound.handle(fileMsg('p1'));
  const { inbound, log } = setup();
  await inbound.handle(fileMsg('d1', { name: 'huge.zip', size: TG_FILE_MAX + 1 }));
  await inbound.handle(fileMsg('d2', { name: 'setup.exe' }));
  assert.deepEqual([...off.log.answers, ...locked.log.answers, ...log.answers].map((a) => a.text), ['tg.r.filesOff', '🔒 tg.r.locked', 'tg.r.tooBig', 'tg.r.blocked']);
  assert.deepEqual([...off.log.fetched, ...locked.log.fetched, ...log.fetched, ...log.sent], []);
});

test('remoteInbound: a failed download is told, so the file can be sent again', async () => {
  const { inbound, log } = setup({ fetchFail: true });
  await inbound.handle(fileMsg('p1'));
  assert.deepEqual(log.answers.map((a) => a.text), ['tg.r.fileFailed']);
  assert.deepEqual(log.sent, []);
});

test('remoteInbound: the photos of one album go together once no more come, counted as one message', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { inbound, log } = setup();
  for (let i = 0; i < 19; i++) await inbound.handle(msg(`m${i}`));
  await inbound.handle(fileMsg('a1', { group: 'g1', caption: 'these three' }));
  await inbound.handle(fileMsg('a2', { group: 'g1' }));
  await inbound.handle(fileMsg('a3', { group: 'g1' }));
  assert.equal(log.sent.length, 19);
  t.mock.timers.tick(2_000);
  assert.equal(log.sent.length, 20);
  assert.equal(log.sent[19].text, 'these three');
  assert.equal(log.sent[19].files!.length, 3);
  assert.deepEqual(log.answers, []);
});

test('remoteInbound: an album waits for a photo that downloads slowly, or fails after a while (T-0605)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { inbound, log } = setup({ fetchFile: async (id) => {
    if (id === 'a1') return;
    await new Promise<void>((r) => { setTimeout(r, 5_000); });
    if (id === 'a3') throw new Error('network');
  } });
  await inbound.handle(fileMsg('a1', { group: 'g1', caption: 'these' }));
  for (const id of ['a2', 'a3']) {
    const coming = inbound.handle(fileMsg(id, { group: 'g1' }));
    t.mock.timers.tick(4_900);
    assert.equal(log.sent.length, 0);
    t.mock.timers.tick(200);
    await coming;
  }
  assert.equal(log.sent.length, 0);
  t.mock.timers.tick(2_000);
  assert.deepEqual(log.sent.map((x) => [x.text, x.files!.length]), [['these', 2]]);
  assert.deepEqual(log.answers.map((a) => a.text), ['tg.r.fileFailed']);
});

test('remoteInbound: an album goes nowhere when files are switched off while one of its photos downloads (T-0605)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const o = { files: true, fetchFile: async (id: string) => { if (id === 'a2') o.files = false; } };
  const { inbound, log } = setup(o);
  await inbound.handle(fileMsg('a1', { group: 'g1' }));
  await inbound.handle(fileMsg('a2', { group: 'g1' }));
  t.mock.timers.tick(2_000);
  assert.deepEqual(log.sent, []);
  assert.equal(log.dropped.length, 2);
});

test('remoteInbound: another bot while an album photo downloads leaves nothing to send later (T-0605)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let land = () => {};
  const { inbound, log } = setup({ fetchFile: (id) => (id === 'a1' ? Promise.resolve() : new Promise<void>((r) => { land = r; })) });
  await inbound.handle(fileMsg('a1', { group: 'g1' }));
  const coming = inbound.handle(fileMsg('a2', { group: 'g1' }));
  inbound.forget();
  land();
  await coming;
  t.mock.timers.tick(5_000);
  assert.deepEqual(log.sent, []);
  assert.equal(log.dropped.length, 2);
});

test('remoteInbound: an album ends when another message comes', async () => {
  const { inbound, log } = setup();
  await inbound.handle(fileMsg('a1', { group: 'g1' }));
  await inbound.handle(msg('and this'));
  assert.deepEqual(log.sent.map((s) => s.files?.length ?? 0), [1, 0]);
});

test('remoteInbound: a file sent while the app was off waits with its words, and Send brings both', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { inbound, log, kept } = setup();
  await inbound.handle(fileMsg('p1', { caption: 'look', date: Math.floor(NOW / 1000) - 3600 }));
  assert.equal(kept.list[0].files?.length, 1);
  t.mock.timers.tick(2_000);
  await inbound.handle(press('h:run', 600));
  assert.equal(log.sent[0].text, 'look');
  assert.equal(log.sent[0].files!.length, 1);
});

test('remoteInbound: a file that finishes downloading after /lock or another bot does not go, and is deleted', async () => {
  let land = () => {};
  const { inbound, log } = setup({ fetchWait: new Promise<void>((r) => { land = r; }) });
  const pending = inbound.handle(fileMsg('p1'));
  inbound.forget();
  land();
  await pending;
  assert.deepEqual(log.sent, []);
  assert.equal(log.dropped.length, 1);
});

test('remoteInbound: /lock right after an album drops it instead of sending it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { inbound, log } = setup();
  await inbound.handle(fileMsg('a1', { group: 'g1' }));
  await inbound.handle(fileMsg('a2', { group: 'g1' }));
  await inbound.handle(msg('/lock'));
  t.mock.timers.tick(2_000);
  assert.deepEqual(log.sent, []);
  assert.equal(log.dropped.length, 2);
});

test('remoteInbound: an album refused at its first file is answered once', async () => {
  const { inbound, log } = setup({ files: false });
  for (const id of ['a1', 'a2', 'a3']) await inbound.handle(fileMsg(id, { group: 'g1' }));
  assert.deepEqual(log.answers.map((a) => a.text), ['tg.r.filesOff']);
});

test('remoteInbound: /drop deletes the files the waiting messages brought', async () => {
  const { inbound, log } = setup({ waiting: [{ text: 'look', replyTo: null, files: ['/saved/x/a.png'] }] });
  await inbound.handle(msg('/drop'));
  assert.deepEqual(log.dropped, ['/saved/x/a.png']);
});

test('remoteInbound: /status, /inbox and /start come with their buttons', async () => {
  const { inbound, log } = setup();
  await inbound.handle(msg('/status'));
  await inbound.handle(msg('/inbox'));
  await inbound.handle(msg('/start'));
  assert.deepEqual(log.answers.map((a) => a.buttons), [
    [[{ text: 'R', data: 'c:refresh' }]],
    [[{ text: '1 · W-01', data: 'i:q1' }]],
    [[{ text: '📊 tg.b.status', data: 'c:status' }, { text: '📥 tg.b.inbox', data: 'c:inbox' }, { text: '❔ tg.b.help', data: 'c:help' }]],
  ]);
});

test('remoteInbound: Open on PC shows the window at the task, and a decision\'s just the window', async () => {
  const { inbound, log } = setup();
  await inbound.handle(press('o:T-0199'));
  await inbound.handle(press('o:d:q1'));
  await inbound.handle(press('o:-'));
  assert.deepEqual(log.opened, ['T-0199', null, null]);
  assert.deepEqual(log.acks.map((a) => a[1]), ['tg.r.opened', 'tg.r.opened', 'tg.r.opened']);
  const locked = setup({ requests: false });
  await locked.inbound.handle(press('o:T-0199'));
  assert.deepEqual(locked.log.opened, []);
  assert.deepEqual(locked.log.acks.map((a) => a[1]), ['tg.r.locked']);
});

test('remoteInbound: Follow up opens the reply box for the task, and the words written there go to its thread', async () => {
  const { inbound, log } = setup({ refs: { 600: 'T-0199' } });
  await inbound.handle(press('w:T-0199'));
  assert.equal(log.prompts.length, 1);
  assert.equal(log.prompts[0][1], 'T-0199');
  assert.match(log.prompts[0][0], /^💬 <b>tg\.b\.follow<\/b>\n<i>#T0199<\/i>$/);
  // The prompt went out as message 600: a reply to it is filed under the task.
  await inbound.handle(msg('also add a test', { reply: 600 }));
  assert.deepEqual(log.sent, [{ text: 'also add a test', replyTo: 'T-0199' }]);
});

test('remoteInbound: Follow up is refused while requests are off', async () => {
  const { inbound, log } = setup({ requests: false });
  await inbound.handle(press('w:T-0199'));
  assert.deepEqual(log.prompts, []);
  assert.deepEqual(log.acks.map((a) => a[1]), ['tg.r.locked']);
});

test('remoteInbound: Answer here opens the reply box for a waiting decision only where a reply would answer it', async () => {
  const plan: Dec = { id: 'pl', source: 'plan', status: 'pending', title: 'Plan <A>', options: [] };
  const done: Dec = { ...question, id: 'q2', status: 'answered' };
  const { inbound, log } = setup({ decisions: [question, plan, done] });
  await inbound.handle(press('w:d:q1'));
  await inbound.handle(press('w:d:pl'));
  await inbound.handle(press('w:d:q2'));
  assert.deepEqual(log.prompts.map((p) => p[1]), ['d:q1', 'd:pl']);
  assert.match(log.prompts[0][0], /tg\.b\.reply<\/b>\n<i>Which database\?<\/i>$/);
  assert.match(log.prompts[1][0], /tg\.b\.revise<\/b>\n<i>Plan &lt;A&gt;<\/i>$/);
  assert.deepEqual(log.acks.map((a) => a[1]), [undefined, undefined, 'tg.r.handled']);
  const title = setup({ decisions: [question], level: 'title' });
  await title.inbound.handle(press('w:d:q1'));
  assert.deepEqual(title.log.acks.map((a) => a[1]), ['tg.r.desktopOnly']);
  const off = setup({ decisions: [question], buttons: false });
  await off.inbound.handle(press('w:d:q1'));
  assert.deepEqual(off.log.acks.map((a) => a[1]), ['tg.r.answersOff']);
});

test('remoteInbound: Retry runs a failed task again and says its new id, or that it cannot', async () => {
  const ok = setup({ retry: 'T-0300' });
  await ok.inbound.handle(press('r:T-0199'));
  // Pressed again (or on an older card): the same new task, not another.
  await ok.inbound.handle(press('r:T-0199', 501));
  assert.deepEqual(ok.log.retried, ['T-0199']);
  assert.deepEqual(ok.log.acks.map((a) => a[1]), ['tg.r.retried(T-0300)', 'tg.r.retried(T-0300)']);
  const no = setup();
  await no.inbound.handle(press('r:T-0199'));
  assert.deepEqual(no.log.acks.map((a) => a[1]), ['tg.r.cannotRetry']);
  const locked = setup({ retry: 'T-0300', requests: false });
  await locked.inbound.handle(press('r:T-0199'));
  assert.deepEqual(locked.log.retried, []);
  assert.deepEqual(locked.log.acks.map((a) => a[1]), ['tg.r.locked']);
});

test('remoteInbound: Turn off switches the automation off and names it; a gone one or a locked phone does nothing', async () => {
  const { inbound, log } = setup();
  await inbound.handle(press('a:auto-1'));
  await inbound.handle(press('a:auto-2'));
  assert.deepEqual(log.autosOff, ['auto-1']);
  assert.deepEqual(log.acks.map((a) => a[1]), ['tg.r.autoOff(Morning PRs)', 'tg.r.autoGone']);
  const locked = setup({ requests: false });
  await locked.inbound.handle(press('a:auto-1'));
  assert.deepEqual(locked.log.autosOff, []);
  assert.deepEqual(locked.log.acks.map((a) => a[1]), ['tg.r.locked']);
});

test('remoteInbound: Refresh draws the status card again in place; the command buttons answer as their commands', async () => {
  const { inbound, log } = setup({ busy: true });
  await inbound.handle(press('c:refresh', 321));
  assert.deepEqual(log.redrawn, [[321, 'STATUS', [[{ text: 'R', data: 'c:refresh' }]]]]);
  await inbound.handle(press('c:inbox'));
  await inbound.handle(press('c:help'));
  await inbound.handle(press('c:stop'));
  assert.deepEqual(log.answers.map((a) => a.text), ['INBOX', 'tg.r.help', 'tg.r.stopped']);
  assert.equal(log.stops, 1);
  assert.equal(log.acks.length, 4);
});

test('remoteInbound: an /inbox button sends a waiting decision again, and says when it is settled', async () => {
  const done: Dec = { ...question, id: 'q2', status: 'answered' };
  const { inbound, log } = setup({ decisions: [question, done] });
  await inbound.handle(press('i:q1'));
  await inbound.handle(press('i:q2'));
  assert.deepEqual(log.shown, ['q1']);
  assert.deepEqual(log.acks.map((a) => a[1]), [undefined, 'tg.r.handled']);
});

test('remoteInbound: words for the Dispatcher carry the phone message, so the answer replies to it', async () => {
  const { inbound, log } = setup();
  const u = msg('what is running?');
  await inbound.handle(u);
  assert.deepEqual(log.asks, [u.message!.message_id]);
});

test('remoteInbound: a button the app did not send is only acknowledged', async () => {
  const { inbound, log } = setup();
  for (const d of ['o:../x', 'c:lock', 'r:', 'w:', 'x:1']) await inbound.handle(press(d));
  assert.deepEqual([log.opened, log.prompts, log.retried, log.answers], [[], [], [], []]);
  assert.equal(log.acks.length, 5);
});

test('remoteInbound: /bot <name> runs that bot and says so; with no name it lists them; off with requests off (T-0347)', async () => {
  const { inbound, log } = setup();
  await inbound.handle(msg('/bot release now'));
  await inbound.handle(msg('/bot'));
  assert.deepEqual(log.bots, ['release', '']);
  assert.deepEqual(log.answers.map((a) => a.text), ['ran release', 'bots: release']);
  assert.deepEqual(log.sent, []);
  const off = setup({ requests: false });
  await off.inbound.handle(msg('/bot release'));
  assert.deepEqual(off.log.bots, []);
  assert.match(off.log.answers[0].text, /tg\.r\.locked/);
});

test('remoteInbound: a /bot sent a while ago (the computer was off) does not run the bot late; it says to send it again', async () => {
  const { inbound, log } = setup();
  await inbound.handle(msg('/bot release', { date: Math.floor(NOW / 1000) - 20 * 60 }));
  assert.deepEqual(log.bots, []);
  assert.match(log.answers[0].text, /tg\.r\.botStale/);
});

test('remote inbound: a step press on a card with several questions keeps the step and redraws that message', async () => {
  const parts = makeParts([{ key: 'L3', question: 'Gap', options: ['A', 'B'], recommended: 'B' }, { key: 'L4', question: 'Text', options: ['A', 'B'] }]).parts;
  const multi: Dec = { id: 'm1', source: 'dispatcher', status: 'pending', title: 'Audit', options: [], parts, step: 0 };
  const { inbound, log } = setup({ decisions: [multi] });
  // Option 1 of L3 is "A" (the recommended "B" is first).
  await inbound.handle(press('q:m1:0:1', 700));
  assert.equal(multi.parts![0].answer, 'A');
  assert.deepEqual(log.steps, [[700, 1]]);
  await inbound.handle(press('q:m1:r', 700));
  assert.equal(multi.step, 2);
  assert.equal(multi.parts![1].answer, null);
  await inbound.handle(press('q:m1:s', 700));
  assert.deepEqual(log.decided, [['m1', 'L3 Gap: A (recommended: B)\nL4 Text: (no answer)']]);
});

test('remote inbound: a question answered in words in the app keeps them when the phone answers the rest and sends (T-0629)', async () => {
  const parts = makeParts([{ key: 'L3', question: 'Gap', options: ['A', 'B'] }, { key: 'L4', question: 'Text', options: ['A', 'B'] }]).parts;
  const multi: Dec = { id: 'm1', source: 'dispatcher', status: 'pending', title: 'Audit', options: [], ...applyStep({ parts, step: 0 }, { act: 'say', q: 0, text: '6px, but only here' })! };
  const { inbound, log } = setup({ decisions: [multi] });
  await inbound.handle(press('q:m1:1:1', 700));
  await inbound.handle(press('q:m1:s', 700));
  assert.deepEqual(log.decided, [['m1', 'L3 Gap: (no option picked)\n  The user\'s own words: 6px, but only here\nL4 Text: B']]);
});

test('remote inbound: a reply to a card with several questions is the words on the question it shows, then the note that sends it (T-0682)', async () => {
  const parts = makeParts([{ key: 'L3', question: 'Gap', options: ['A', 'B'] }, { key: 'L4', question: 'Text', options: ['A', 'B'] }]).parts;
  const multi: Dec = { id: 'm1', source: 'dispatcher', status: 'pending', title: 'Audit', options: [], parts, step: 0 };
  const { inbound, log } = setup({ decisions: [multi], refs: { 700: 'd:m1', 701: 'd:m1' }, steps: { 700: 'L4', 701: '' } });
  await inbound.handle(press('q:m1:0:1', 700));
  await inbound.handle(msg('only on the board', { reply: 700 }));
  assert.deepEqual([multi.parts![1].say, multi.step, log.shown, log.decided], ['only on the board', 2, ['m1'], []]);
  await inbound.handle(msg('after lunch', { reply: 701 }));
  assert.deepEqual(log.decided, [['m1', 'L3 Gap: B\nL4 Text: (no option picked)\n  The user\'s own words: only on the board\nNote: after lunch']]);
});

test('remote inbound: a reply goes to the question its message shows, not the one the computer moved the card to (T-0682)', async () => {
  const parts = makeParts([{ key: 'L3', question: 'Gap', options: ['A', 'B'] }, { key: 'L4', question: 'Text', options: ['A', 'B'] }]).parts;
  const multi: Dec = { id: 'm1', source: 'dispatcher', status: 'pending', title: 'Audit', options: [], parts, step: 2 };
  const { inbound, log } = setup({ decisions: [multi], refs: { 700: 'd:m1' }, steps: { 700: 'L3' } });
  await inbound.handle(msg('wider', { reply: 700 }));
  // The card is on its summary by now, and still nothing is sent.
  assert.deepEqual([multi.parts!.map((p) => p.say), multi.say, log.shown, log.decided], [['wider', undefined], undefined, ['m1'], []]);
  // A second reply to the same message adds to its question.
  await inbound.handle(msg('on the board', { reply: 700 }));
  assert.deepEqual([multi.parts!.map((p) => p.say), log.decided], [['wider\non the board', undefined], []]);
});

test('remote inbound: a reply to the summary keeps the note written on the computer, and sends only from the summary (T-0682)', async () => {
  const parts = makeParts([{ key: 'L3', question: 'Gap', options: ['A', 'B'] }]).parts;
  const multi: Dec = { id: 'm1', source: 'dispatcher', status: 'pending', title: 'Audit', options: [], parts, step: 0, say: 'after lunch' };
  const { inbound, log } = setup({ decisions: [multi], refs: { 700: 'd:m1' }, steps: { 700: '' } });
  await inbound.handle(msg('one PR', { reply: 700 }));
  assert.deepEqual([multi.say, log.shown, log.decided], ['after lunch\none PR', ['m1'], []]);
  multi.step = 1;
  await inbound.handle(msg('thanks', { reply: 700 }));
  assert.deepEqual(log.decided, [['m1', 'L3 Gap: (no answer)\nNote: after lunch\n  one PR\n  thanks']]);
});

test('remote inbound: a reply to a message whose question is not known saves nothing and shows the card again (T-0682)', async () => {
  const parts = makeParts([{ key: 'L3', question: 'Gap', options: ['A', 'B'] }]).parts;
  const multi: Dec = { id: 'm1', source: 'dispatcher', status: 'pending', title: 'Audit', options: [], parts, step: 1 };
  const { inbound, log } = setup({ decisions: [multi], refs: { 700: 'd:m1' }, steps: { 700: 'L9' } });
  await inbound.handle(msg('wider', { reply: 700 }));
  assert.deepEqual([multi.parts![0].say, multi.say, log.shown, log.decided], [undefined, undefined, ['m1'], []]);
  assert.match(log.answers[0].text, /tg\.r\.changed/);
});

test('remote inbound: a step press on a settled card only loses its buttons', async () => {
  const parts = makeParts([{ key: 'L3', question: 'Gap', options: ['A', 'B'] }, { key: 'L4', question: 'Text', options: ['A', 'B'] }]).parts;
  const { inbound, log } = setup({ decisions: [{ id: 'm1', source: 'dispatcher', status: 'answered', title: 'Audit', options: [], parts, step: 0 }] });
  await inbound.handle(press('q:m1:0:0', 701));
  assert.deepEqual(log.cleared, [701]);
  assert.equal(log.acks.at(-1)?.[1], 'tg.r.handled');
  assert.deepEqual(log.steps, []);
});

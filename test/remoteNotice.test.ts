import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  REMOTE_PREFS_DEFAULT, SendQueue, cleanPrefs, connectedMessage, decisionNews, newsEvent, newsGroup, newsKey, newsMessage, newsRef, plainText,
  PHONE_COMMAND_MAX, helloButtons, platformName, settledMessage, type Outgoing, type RemoteNews,
} from '../src/shared/remoteNotice';
import { decisionButtons, offersAnswers, readPress, remoteChoices } from '../src/shared/remoteDecision';
import { htmlProblem } from '../src/shared/tgMessage';

const say = ((k: string, v?: Record<string, string | number>) => `${k}${v ? JSON.stringify(v) : ''}`) as never;

const question: RemoteNews = { type: 'decision', id: 'd1', source: 'question', who: 'W-03', title: 'Which name?', detail: 'Pick one:\n```ts\nconst secret = 1;\n```\nFoo or bar', options: [{ label: 'foo' }, { label: 'bar' }], task: 'T-0201', repo: 'app' };
const result: RemoteNews = { type: 'result', task: 'T-1', who: 'W-03', title: 'Add login', summary: 'Added the form.\n```\ncode\n```', ok: true, code: true, prUrl: 'https://github.com/o/r/pull/7', links: ['https://claude.ai/artifact/x'], repo: 'app' };
const answers = decisionButtons('d1', [{ label: 'foo', answer: 'foo' }, { label: 'bar', answer: 'bar' }], 'Q');
/** A run_script card as news, and the buttons it goes with at the summary level. */
const script = (code: string) => {
  const d = { id: 's1', source: 'dispatcher' as const, workerId: null, title: 'Run "build"?', detail: '', code, options: [{ label: 'Run' }, { label: 'Not now' }], script: { id: 'x', name: 'build', repo: 'app', cmd: code } };
  return decisionNews(d, remoteChoices(say, d));
};
const scriptButtons = (n: RemoteNews) => (n.type === 'decision' && offersAnswers(n, { buttons: true, level: 'summary' }) ? decisionButtons(n.id, n.choices!, n.title) : []);
const prButton = { text: 'noti.pr{"n":"7"}', url: 'https://github.com/o/r/pull/7' };
const artifactButton = { text: 'tg.l.artifact', url: 'https://claude.ai/artifact/x' };
const artifactButton2 = { text: 'tg.l.artifact', url: 'https://claude.ai/artifact/abc' };
/** 3A's second row. */
const openQ = { text: '🖥 tg.b.open', data: 'o:T-0201' };
const openT1 = { text: '🖥 tg.b.open', data: 'o:T-1' };
const followT1 = { text: '💬 tg.b.follow', data: 'w:T-1' };
const usage: RemoteNews = { type: 'usage', id: 'acc1', account: 'Work', win: '5h', pct: 82.4, reset: '16:00', out: '15:20' };
const limit: RemoteNews = { type: 'limit', key: 'claude:2026-11-29T07:00:00.000Z', until: '16:00', waiting: 3 };
const auto: RemoteNews = { type: 'auto', id: 'auto-1', run: 'c-5', title: 'Morning PRs', at: '09:00', ok: true, text: 'Merged 2.\n```\ngit log\n```' };

test('remoteNotice: prefs default to every kind on and summaries; bad values fall back', () => {
  assert.deepEqual(cleanPrefs(null), REMOTE_PREFS_DEFAULT);
  assert.deepEqual(cleanPrefs({ events: { prs: false, errors: 'no' }, level: 'title', requests: 'yes', buttons: 1 }), { events: { decisions: true, results: true, prs: false, errors: true, replies: true }, level: 'title', requests: true, buttons: true, files: true });
  assert.equal(cleanPrefs({ requests: false }).requests, false);
  assert.equal(cleanPrefs({ buttons: false }).buttons, false);
  assert.equal(cleanPrefs({ files: false }).files, false);
  assert.equal(cleanPrefs({ level: 'all' }).level, 'summary');
});

test('remoteNotice: code blocks and indented code never leave, and long text is cut', () => {
  assert.equal(plainText('a\n```\nsecret\n```\nb'), 'a\n…\nb');
  assert.equal(plainText('a\n    indented secret\nb'), 'a\nb');
  assert.equal(plainText('x'.repeat(50), 10), `${'x'.repeat(9)}…`);
  assert.equal(plainText('a\n```\nnever closed'), 'a\n…');
});

test('remoteNotice: a Worker question is a card with its facts, its detail quoted, and its options when it has no buttons', () => {
  assert.deepEqual(newsMessage(say, question, 'summary'), {
    text: '🟡 <b>Which name?</b>\n<i>tg.k.decide · W-03 · #T0201 · app</i>\n<blockquote expandable>Pick one:\n…\nFoo or bar\n\n· foo\n· bar</blockquote>',
    buttons: [[openQ]],
    quiet: false,
  });
});

test('remoteNotice: a question with buttons leaves its options to them', () => {
  assert.deepEqual(newsMessage(say, question, 'summary', answers), {
    text: '🟡 <b>Which name?</b>\n<i>tg.k.decide · W-03 · #T0201 · app</i>\n<blockquote>Pick one:\n…\nFoo or bar</blockquote>',
    buttons: [...answers, [openQ]],
    quiet: false,
  });
});

test('remoteNotice: at the title level a question is its title and facts only; a Dispatcher question says so', () => {
  assert.equal(newsMessage(say, question, 'title').text, '🟡 <b>Which name?</b>\n<i>tg.k.decide · W-03 · #T0201 · app</i>');
  assert.equal(newsMessage(say, { ...question, who: null, task: null, repo: null } as RemoteNews, 'title').text, '🟡 <b>Which name?</b>\n<i>tg.k.decide · tg.st.dispatcher</i>');
});

test('remoteNotice: a permission without its buttons names who asks and never what it would run', () => {
  const m = newsMessage(say, { ...question, source: 'permission', title: 'Bash: rm -rf /' } as RemoteNews, 'title');
  assert.deepEqual(m, { text: '🔐 <b>tg.k.perm</b>\n<i>tg.k.decide · W-03 · #T0201 · app</i>', buttons: [[openQ]], quiet: false });
});

test('remoteNotice: a permission with Allow and Deny shows what it would run above them (T-0548)', () => {
  const n = decisionNews({ id: 'd1', source: 'permission', workerId: 'W-03', title: 'Run a command', detail: '', code: 'npm install left-pad',
    options: [{ label: 'allow' }, { label: 'deny' }, { label: 'allow-task', description: 'npm' }], taskId: 'T-0201', brief: { what: 'Install a package', why: 'Not on the allow list', risk: '' } }, [], 'app');
  const yes = decisionButtons('d1', [{ label: 'allow', answer: 'allow' }, { label: 'deny', answer: 'deny' }], 'Q');
  const m = newsMessage(say, n, 'summary', yes);
  assert.match(m.text, /^🔐 <b>tg\.k\.perm<\/b>\n<i>tg\.k\.decide · W-03 · #T0201 · app<\/i>/);
  assert.match(m.text, /Run a command[\s\S]*brief\.what: Install a package\nbrief\.why: Not on the allow list[\s\S]*npm install left-pad/);
  assert.ok(!m.text.includes('allow-task'), 'the options are its buttons, not listed');
  assert.deepEqual(m.buttons, [...yes, [openQ]]);
  assert.equal(htmlProblem(m.text), null);
  // Settled, it is the answer only.
  assert.ok(!settledMessage(say, n, 'summary', 'allow').includes('left-pad'));
});

test('remoteNotice: a permission\'s command goes whole, indented lines kept; one too long to show whole has none (T-0548)', () => {
  const base = { id: 'd1', source: 'permission' as const, workerId: 'W-03', title: 'Run a command', detail: '', options: [], taskId: 'T-0201' };
  const script = "cat > x.sh <<'EOF'\n    rm -rf build\n\tnpm ci\nEOF";
  const n = decisionNews({ ...base, code: script });
  assert.equal(n.type === 'decision' && n.command, script);
  const m = newsMessage(say, n, 'summary', decisionButtons('d1', [{ label: 'allow', answer: 'allow' }], 'Q'));
  assert.ok(m.text.includes('    rm -rf build\n\tnpm ci'), 'every line, as it would run');
  const long = decisionNews({ ...base, code: `echo ${'x'.repeat(PHONE_COMMAND_MAX)}` });
  assert.equal(long.type === 'decision' && long.command, undefined);
});

test('remoteNotice: a saved script is shown whole, indented lines kept, above its Run button (T-0605)', () => {
  const code = "if (Test-Path dist) {\n    Remove-Item -Recurse -Force dist\n}\n\tnpm run build";
  const n = script(code);
  const m = newsMessage(say, n, 'summary', scriptButtons(n));
  assert.ok(m.text.includes('{\n    Remove-Item -Recurse -Force dist\n}\n\tnpm run build'), m.text);
  assert.deepEqual(m.buttons.map((r) => r.map((b) => b.text)), [['Run', 'Not now'], ['💬 tg.b.reply']]);
  // At the limit still whole, its last line there.
  const most = `${'x'.repeat(PHONE_COMMAND_MAX - 9)}\nlast one`;
  assert.ok(newsMessage(say, script(most), 'summary', scriptButtons(script(most))).text.includes('x\nlast one'));
});

test('remoteNotice: a saved script too long to show whole has no Run button; it is opened on the computer (T-0605)', () => {
  const n = script(`${'echo step\n'.repeat(PHONE_COMMAND_MAX / 10)}rm -rf ../releases`);
  assert.deepEqual(scriptButtons(n), []);
  const m = newsMessage(say, n, 'summary', []);
  assert.match(m.text, /echo step…/);
  assert.deepEqual(m.buttons, [[{ text: '🖥 tg.b.open', data: 'o:d:s1' }]]);
});

test('remoteNotice: a Dispatcher question offers Answer here at the summary level, and Open on PC otherwise', () => {
  const q = { ...question, who: null, task: null } as RemoteNews;
  assert.deepEqual(newsMessage(say, q, 'summary', answers).buttons, [...answers, [{ text: '💬 tg.b.reply', data: 'w:d:d1' }]]);
  assert.deepEqual(newsMessage(say, q, 'title', answers).buttons, [...answers, [{ text: '🖥 tg.b.open', data: 'o:d:d1' }]]);
});

test('remoteNotice: a plan comes in an expandable quote with its buttons', () => {
  const m = newsMessage(say, { ...question, source: 'plan', title: 'Login', plan: '1. a\n2. b' } as RemoteNews, 'summary', answers);
  assert.equal(m.text, '📝 <b>tg.k.plan{&quot;title&quot;:&quot;Login&quot;}</b>\n<i>tg.k.approve · W-03 · #T0201 · app</i>\n<blockquote expandable>1. a\n2. b</blockquote>');
  assert.deepEqual(m.buttons, [...answers, [{ text: '💬 tg.b.revise', data: 'w:d:d1' }]]);
  // Without its buttons (title level, answers off), a plan is opened on the computer.
  assert.deepEqual(newsMessage(say, { ...question, source: 'plan', title: 'Login' } as RemoteNews, 'title').buttons, [[openQ]]);
});

test('remoteNotice: a finished task has its facts, its summary without code, and its links as buttons', () => {
  assert.deepEqual(newsMessage(say, result, 'summary'), {
    text: '✅ <b>Add login</b>\n<i>res.doneLabel · W-03 · #T1 · app</i>\n<blockquote>Added the form.\n…</blockquote>',
    buttons: [[prButton, artifactButton], [followT1, openT1]],
    quiet: false,
  });
  assert.deepEqual(newsMessage(say, result, 'title'), { text: '✅ <b>Add login</b>\n<i>res.doneLabel · W-03 · #T1 · app</i>', buttons: [[followT1, openT1]], quiet: false });
  assert.equal(newsMessage(say, { ...result, prUrl: null, links: [] } as RemoteNews, 'title').text, '✅ <b>Add login</b>\n<i>res.doneLabel · W-03 · #T1 · app · noti.noPr</i>');
});

test('remoteNotice: more than three links go as a list of links under the card', () => {
  const links = ['https://a.example/1', 'https://b.example/2', 'https://c.example/3'];
  const m = newsMessage(say, { ...result, links } as RemoteNews, 'summary');
  assert.deepEqual(m.buttons, [[followT1, openT1]]);
  assert.match(m.text, /\n• <a href="https:\/\/github\.com\/o\/r\/pull\/7">noti\.pr\{&quot;n&quot;:&quot;7&quot;\}<\/a>\n• <a href="https:\/\/a\.example\/1">a\.example<\/a>/);
  assert.equal(htmlProblem(m.text), null);
});

test('remoteNotice: a review addressed or CI fixed names its PR and comes without a sound', () => {
  const m = newsMessage(say, { ...result, step: 'review', label: 'Review' } as RemoteNews, 'summary');
  assert.deepEqual(m, {
    text: '🔧 <b>Add login</b>\n<i>Review · W-03 · #T1 · noti.pr{&quot;n&quot;:&quot;7&quot;}</i>\n<blockquote>Added the form.\n…</blockquote>',
    buttons: [[prButton, artifactButton]],
    quiet: true,
  });
  assert.equal(newsMessage(say, { ...result, step: 'ci' } as RemoteNews, 'title').quiet, true);
  assert.equal(newsMessage(say, { ...result, step: 'followup' } as RemoteNews, 'title').quiet, false);
});

test('remoteNotice: a failed task sends its title, never its error text', () => {
  const m = newsMessage(say, { ...result, ok: false, summary: 'npm ERR! cat .env' } as RemoteNews, 'summary');
  assert.equal(m.text, '❌ <b>Add login</b>\n<i>noti.failed · W-03 · #T1 · app</i>');
  assert.equal(m.quiet, false);
  assert.deepEqual(m.buttons, [[prButton, artifactButton], [{ text: '🔁 tg.b.retry', data: 'r:T-1' }, openT1]]);
});

test('remoteNotice: a merged PR rings with its button; a closed one comes without a sound', () => {
  const pr: RemoteNews = { type: 'pr', task: 'T-0199', title: 'Add <login>', merged: true, prUrl: 'https://github.com/o/r/pull/7' };
  assert.deepEqual(newsMessage(say, pr, 'summary'), { text: '🟣 <b>Add &lt;login&gt;</b>\n<i>noti.pr{&quot;n&quot;:&quot;7&quot;} tg.k.merged · #T0199</i>', buttons: [[prButton]], quiet: false });
  assert.deepEqual(newsMessage(say, { ...pr, merged: false, title: 'Add login' } as RemoteNews, 'title'), { text: '⚪ <b>Add login</b>\n<i>noti.pr{&quot;n&quot;:&quot;7&quot;} tg.k.closed · #T0199</i>', buttons: [], quiet: true });
});

test('remoteNotice: work merged without a PR says merged, and names no PR', () => {
  const m = newsMessage(say, { type: 'pr', task: 'T-0199', title: 'Add login', merged: true, prUrl: null }, 'summary');
  assert.deepEqual(m, { text: '🟣 <b>Add login</b>\n<i>tg.k.merged · #T0199</i>', buttons: [], quiet: false });
});

test('remoteNotice: an error is its first line, escaped, at either level', () => {
  const e: RemoteNews = { type: 'error', text: 'Boom & <b>\n$ cat secrets.txt\nhunter2', who: 'W-03' };
  assert.equal(newsMessage(say, e, 'summary').text, '⚠️ <b>tg.n.error</b>\n<i>W-03</i>\n<blockquote>Boom &amp; &lt;b&gt;</blockquote>');
  assert.equal(newsMessage(say, { type: 'error', text: 'Boom' }, 'title').text, '⚠️ <b>tg.n.error</b>\n<blockquote>Boom</blockquote>');
  assert.deepEqual(newsMessage(say, e, 'title').buttons, [[{ text: '🖥 tg.b.open', data: 'o:-' }]]);
});

test('remoteNotice: a Dispatcher answer keeps its bold and code, without code blocks, at either level', () => {
  const n: RemoteNews = { type: 'reply', id: 'c-9', text: 'Gave **it** to `W-02`.\n```\nsecret\n```' };
  assert.deepEqual(newsMessage(say, n, 'title'), { text: 'Gave <b>it</b> to <code>W-02</code>.\n…', buttons: [], quiet: false });
  // With decisions waiting, a button opens them.
  assert.deepEqual(newsMessage(say, n, 'summary', [], { waiting: 2 }).buttons, [[{ text: '📥 tg.b.decisions{"n":2}', data: 'c:inbox' }]]);
});

test('remoteNotice: usage past the threshold rings with its window, reset, forecast and account', () => {
  assert.deepEqual(newsMessage(say, usage, 'summary'), {
    text: '⏳ <b>tg.k.usage{&quot;p&quot;:82}</b>\n<i>tg.k.usageWin{&quot;w&quot;:&quot;5h&quot;} · tg.k.usageReset{&quot;t&quot;:&quot;16:00&quot;} · tg.k.usageOut{&quot;t&quot;:&quot;15:20&quot;} · Work</i>',
    buttons: [], quiet: false,
  });
  // Times not known are left out, at either level.
  assert.equal(newsMessage(say, { ...usage, reset: null, out: null } as RemoteNews, 'title').text, '⏳ <b>tg.k.usage{&quot;p&quot;:82}</b>\n<i>tg.k.usageWin{&quot;w&quot;:&quot;5h&quot;} · Work</i>');
});

test('remoteNotice: every account at its limit rings with when it is back and what waits', () => {
  assert.deepEqual(newsMessage(say, limit, 'summary'), {
    text: '🛑 <b>tg.k.limit</b>\n<i>tg.k.limitUntil{&quot;t&quot;:&quot;16:00&quot;} · tg.k.waiting{&quot;n&quot;:3}</i>', buttons: [], quiet: false,
  });
  assert.equal(newsMessage(say, { ...limit, until: null, waiting: 0 } as RemoteNews, 'title').text, '🛑 <b>tg.k.limit</b>');
});

test('remoteNotice: an automation\'s result comes silent with its answer quoted, Result and Turn off', () => {
  const row = [{ text: '📄 tg.b.result', data: 'o:-' }, { text: '⏸ tg.b.autoOff', data: 'a:auto-1' }];
  assert.deepEqual(newsMessage(say, auto, 'summary'), {
    text: '🤖 <b>Morning PRs</b>\n<i>tg.k.auto · 09:00 · tg.k.autoDone</i>\n<blockquote>Merged 2.\n…</blockquote>', buttons: [row], quiet: true,
  });
  assert.equal(newsMessage(say, auto, 'title').text, '🤖 <b>Morning PRs</b>\n<i>tg.k.auto · 09:00 · tg.k.autoDone</i>');
  // A run that failed rings, with its title only.
  assert.deepEqual(newsMessage(say, { ...auto, ok: false } as RemoteNews, 'summary'), { text: '❌ <b>Morning PRs</b>\n<i>tg.k.auto · 09:00 · tg.k.autoFailed</i>', buttons: [row], quiet: false });
});

test('remoteNotice: a settled decision is the same card marked decided with the answer under it', () => {
  assert.equal(settledMessage(say, question, 'summary', 'foo'), '✅ <b>Which name?</b>\n<i>tg.k.decided · W-03 · #T0201</i>\n<blockquote>Pick one:\n…\nFoo or bar</blockquote>\n→ <b>foo</b>');
  assert.equal(settledMessage(say, question, 'title', 'Use\n  <Postgres>'), '✅ <b>Which name?</b>\n<i>tg.k.decided · W-03 · #T0201</i>\n→ <b>Use &lt;Postgres&gt;</b>');
  assert.equal(settledMessage(say, { ...question, source: 'permission' } as RemoteNews, 'summary', null), '⚪ <b>tg.k.perm</b>\n<i>tg.d.withdrawn · W-03 · #T0201</i>');
});

test('remoteNotice: the hello names the computer and how many kinds of news are on', () => {
  assert.equal(connectedMessage(say, platformName('win32'), REMOTE_PREFS_DEFAULT), '🟢 <b>tg.k.connected</b>\n<i>Windows · tg.k.kinds{&quot;n&quot;:5}</i>');
  assert.match(connectedMessage(say, platformName('darwin'), cleanPrefs({ events: { prs: false } })), /macOS · tg\.k\.kinds\{&quot;n&quot;:4\}/);
});

test('remoteNotice: every card is HTML Telegram parses, whatever the text holds', () => {
  const nasty = 'a <b>&amp; "q" <a href="javascript:x">y</a> </blockquote>';
  const all: RemoteNews[] = [
    { ...question, title: nasty, detail: nasty } as RemoteNews,
    { ...result, title: nasty, summary: nasty, links: ['javascript:alert(1)', 'https://x.example/"><b>'] } as RemoteNews,
    { type: 'pr', task: 'T-1', title: nasty, merged: true, prUrl: 'https://github.com/o/r/pull/1' },
    { type: 'error', text: nasty },
    { type: 'reply', id: 'c', text: `**${nasty}** \`${nasty}\`` },
    { ...usage, account: nasty, reset: nasty } as RemoteNews,
    { ...limit, until: nasty } as RemoteNews,
    { ...auto, title: nasty, at: nasty, text: nasty } as RemoteNews,
  ];
  for (const n of all) {
    const m = newsMessage(say, n, 'summary', n.type === 'decision' ? answers : []);
    assert.equal(htmlProblem(m.text), null, m.text);
    assert.doesNotMatch(m.text, /href="(?!https:)/);
    for (const b of m.buttons.flat()) if (b.url) assert.match(b.url, /^https:\/\//);
  }
});

test('remoteNotice: a decision as news carries its task and repository', () => {
  const n = decisionNews({ id: 'd2', source: 'question', workerId: 'W-01', title: 't', detail: '', options: [{ label: 'a', description: 'secret' }], code: null, taskId: 'T-5' }, [], 'app');
  assert.deepEqual(n, { type: 'decision', id: 'd2', source: 'question', who: 'W-01', title: 't', detail: '', options: [{ label: 'a', description: 'secret' }], choices: [], plan: undefined, task: 'T-5', repo: 'app' });
});

test('remoteNotice: a decision as news carries its one-line fields and the pages its refs name, never a file', () => {
  const brief = { what: 'Pick a layout', why: 'Two mock-ups are ready', risk: 'None', out: 'One merged PR' };
  const refs = [{ url: 'https://claude.ai/artifact/abc', name: 'A' }, { path: 'C:\\x\\a.png' }, { url: 'https://claude.ai/artifact/abc', option: 'A' }];
  const n = decisionNews({ id: 'd3', source: 'dispatcher', workerId: null, title: 'Which layout?', detail: '', options: [{ label: 'A', recommended: true }], code: null, brief, refs });
  assert.deepEqual(n.type === 'decision' && [n.brief, n.links, n.options], [brief, ['https://claude.ai/artifact/abc'], [{ label: 'A', recommended: true }]]);
});

test('remoteNotice: a Dispatcher card shows What, Why, Risk and Result, each option with its description, the recommended one marked, and its links', () => {
  const n = decisionNews({
    id: 'd4', source: 'dispatcher', workerId: null, title: 'Which layout?', detail: '', code: null,
    brief: { what: 'Which layout?', why: 'Two mock-ups', risk: 'Low', out: 'A PR' },
    options: [{ label: 'Cards', description: 'Easier to scan', recommended: true }, { label: 'Table' }],
    refs: [{ url: 'https://claude.ai/artifact/abc' }],
  }, [{ label: 'Cards', answer: 'Cards', recommended: true }, { label: 'Table', answer: 'Table' }]);
  const buttons = decisionButtons('d4', [{ label: 'Cards', answer: 'Cards', recommended: true }, { label: 'Table', answer: 'Table' }], 'Q');
  const m = newsMessage(say, n, 'summary', buttons);
  assert.equal(m.text, '🟡 <b>Which layout?</b>\n<i>tg.k.decide · tg.st.dispatcher</i>\n'
    + '<blockquote expandable>brief.why: Two mock-ups\nbrief.risk: Low\nbrief.out: A PR\n\n⭐ Cards (dec.recommended) — Easier to scan\n· Table</blockquote>');
  assert.deepEqual(m.buttons, [buttons[0], [artifactButton2], [{ text: '💬 tg.b.reply', data: 'w:d:d4' }]]);
  // Settled, the same card ends with the answer; the options and links are gone with the buttons.
  assert.equal(settledMessage(say, n, 'summary', 'Cards'), '✅ <b>Which layout?</b>\n<i>tg.k.decided · tg.st.dispatcher</i>\n'
    + '<blockquote>brief.why: Two mock-ups\nbrief.risk: Low\nbrief.out: A PR</blockquote>\n→ <b>Cards</b>');
  // At the title level: no fields, options or links.
  assert.equal(newsMessage(say, n, 'title', buttons).text, '🟡 <b>Which layout?</b>\n<i>tg.k.decide · tg.st.dispatcher</i>');
});

test('remoteNotice: an option too long for its button is listed whole in the card', () => {
  const long = `Keep ${'the old layout '.repeat(5)}for now`;
  const n = decisionNews({ id: 'd5', source: 'dispatcher', workerId: null, title: 'Which?', detail: '', code: null, options: [{ label: long }, { label: 'New' }] });
  const buttons = decisionButtons('d5', [{ label: long, answer: long }, { label: 'New', answer: 'New' }], 'Q');
  assert.match(newsMessage(say, n, 'summary', buttons).text, new RegExp(`· ${long}\\n· New`));
  assert.doesNotMatch(newsMessage(say, { ...n, options: [{ label: 'Old' }, { label: 'New' }] } as RemoteNews, 'summary', buttons).text, /blockquote/);
});

test('remoteNotice: kinds, keys and burst groups', () => {
  assert.equal(newsEvent(question), 'decisions');
  assert.equal(newsEvent(result), 'results');
  assert.equal(newsEvent({ type: 'error', text: 'x' }), 'errors');
  assert.equal(newsKey(question), 'decision:d1');
  assert.equal(newsKey(result), newsKey({ ...result }));
  assert.notEqual(newsKey(result), newsKey({ ...result, summary: 'other' } as RemoteNews));
  assert.equal(newsGroup(result), 'info:W-03');
  assert.equal(newsGroup({ ...result, ok: false } as RemoteNews), 'info:W-03:failed');
  assert.equal(newsGroup({ ...question, who: null } as RemoteNews), 'decision:dispatcher');
  // Usage is told with the errors and an automation with the results; once a window period, once a limit, once a run.
  assert.deepEqual([usage, limit, auto].map(newsEvent), ['errors', 'errors', 'results']);
  assert.deepEqual([usage, limit, auto].map(newsKey), ['usage:acc1:5h:16:00', 'limit:claude:2026-11-29T07:00:00.000Z', 'auto:c-5']);
  assert.deepEqual([usage, limit, auto].map(newsGroup), ['usage', 'limit', 'auto:auto-1']);
  assert.deepEqual([usage, limit, auto].map(newsRef), [undefined, undefined, undefined]);
});

const out = (key: string, group = key, o: Partial<Outgoing> = {}): Outgoing => ({ key, group, text: key, silent: false, urgent: false, ...o });

test('remoteNotice: the queue drops a repeat within its window and takes it again after', () => {
  const q = new SendQueue(50, 1000);
  assert.equal(q.add(out('a'), 0), true);
  q.next();
  assert.equal(q.add(out('a'), 500), false);
  assert.equal(q.add(out('a'), 1500), true);
});

test('remoteNotice: news of one group close together stays separate cards, each with its own reference', () => {
  const q = new SendQueue();
  q.add(out('a', 'g', { silent: true, ref: 'c-1' }), 0);
  q.add(out('b', 'g', { ref: 'c-2' }), 1);
  assert.equal(q.size, 2);
  assert.deepEqual(q.items.map((x) => [x.text, x.silent, x.ref]), [['a', true, 'c-1'], ['b', false, 'c-2']]);
});

test('remoteNotice: news in a message that was dropped or cleared can be told again', () => {
  const q = new SendQueue(50, 1000);
  q.add(out('a', 'g'), 0);
  q.add(out('b', 'g'), 0);
  q.forget(q.next()!);
  assert.equal(q.add(out('a', 'g'), 1), true);
  q.clear();
  assert.equal(q.add(out('b', 'g'), 2), true);
});

test('remoteNotice: a full queue drops its oldest news that is not a decision', () => {
  const q = new SendQueue(3);
  q.add(out('d', 'd', { urgent: true }), 0);
  q.add(out('a'), 0);
  q.add(out('b'), 0);
  q.add(out('c'), 0);
  assert.deepEqual(q.items.map((x) => x.key), ['d', 'b', 'c']);
  q.retry(out('z'));
  assert.equal(q.next()!.key, 'z');
});

test('remoteNotice: what a reply on the phone is about', () => {
  const n: RemoteNews = { type: 'reply', id: 'c-9', text: 'x' };
  assert.equal(newsEvent(n), 'replies');
  assert.equal(newsRef(n), 'c-9');
  assert.equal(newsRef(result), 'T-1');
  assert.equal(newsRef(question), 'd:d1');
  assert.equal(newsRef({ type: 'error', text: 'x' }), undefined);
});

test('remoteNotice: the hello has the status, inbox and commands buttons', () => {
  assert.deepEqual(helloButtons(say), [[{ text: '📊 tg.b.status', data: 'c:status' }, { text: '📥 tg.b.inbox', data: 'c:inbox' }, { text: '❔ tg.b.help', data: 'c:help' }]]);
});

test('remoteNotice: every button of every kind fits Telegram\'s 64 bytes and reads back as a press', () => {
  const kinds: RemoteNews[] = [question, { ...question, source: 'plan', plan: 'x' } as RemoteNews, { ...question, source: 'permission' } as RemoteNews, result, { ...result, ok: false } as RemoteNews, { type: 'error', text: 'x' }, auto];
  for (const n of kinds) {
    for (const b of newsMessage(say, n, 'summary', answers).buttons.flat()) {
      if (b.url) continue;
      assert.ok(Buffer.byteLength(b.data!) <= 64, b.data!);
      assert.notEqual(readPress(b.data), null, b.data!);
    }
  }
});

test('remoteNotice: a first message goes before what waits and is never pushed out; what is, is told', () => {
  const q = new SendQueue(2, 1000);
  const gone: string[] = [];
  q.dropped = (o) => gone.push(o.key);
  q.add(out('a', 'a', { urgent: true }), 0);
  q.add(out('note', 'note', { urgent: true, first: true }), 0);
  assert.deepEqual(q.items.map((x) => x.key), ['note', 'a']);
  q.add(out('b', 'b', { urgent: true }), 0);
  assert.deepEqual(q.items.map((x) => x.key), ['note', 'b']);
  assert.deepEqual(gone, ['a']);
});

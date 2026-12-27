import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DIGEST_MAX, MEM_BUDGET, botDigest, budgetLabel, dispatcherDigest, fitNewest, fitParts, hasEntries, helperDigest, lineDate, memoryBudget, rankHits,
  recencyBonus, workerDigest, type MemoryText,
} from '../src/shared/memoryBudget';

const file = (title: string, n: number, word = 'entry') =>
  `# ${title}\n\nIntro line.\n\n${Array.from({ length: n }, (_, i) => `- ${word} ${i} ${'x'.repeat(40)} _(2026-11-${String((i % 28) + 1).padStart(2, '0')})_`).join('\n')}\n`;

const mem = (rel: string, text: string, updatedAt = ''): MemoryText => ({ rel, text, updatedAt });
const topic = (rel: string, about: string, ...entries: string[]) => mem(rel, `# ${rel}\n> ${about}\n\n${entries.map((e) => `- ${e}\n`).join('')}`);

test('memoryBudget: preferences and repository notes have a budget, core and topics, other files none', () => {
  assert.equal(memoryBudget('preferences.md'), MEM_BUDGET.preference);
  assert.equal(memoryBudget('repos/app.md'), MEM_BUDGET.repo);
  assert.equal(memoryBudget('preferences/ui.md'), MEM_BUDGET.topic);
  assert.equal(memoryBudget('repos/app/tests.md'), MEM_BUDGET.topic);
  assert.equal(memoryBudget('tasks/2026-11.md'), null);
  assert.equal(memoryBudget('notes.md'), null);
});

test('memoryBudget: a file within its budget is kept as it is', () => {
  const f = file('Prefs', 3);
  assert.equal(fitNewest(f, 5000), f.trim());
});

test('memoryBudget: a cut file keeps its title and its newest entries, and marks the cut', () => {
  const out = fitNewest(file('Prefs', 100), 600);
  assert.ok(out.length <= 600);
  const lines = out.split('\n');
  assert.equal(lines[0], '# Prefs');
  assert.equal(lines[1], '…');
  assert.match(lines.at(-1)!, /^- entry 99 /);
  assert.ok(!out.includes('Intro line.'));
  assert.ok(!out.includes('entry 0 '));
});

test('memoryBudget: an entry with indented lines stays whole or goes whole', () => {
  const f = `# T\n\n- old ${'a'.repeat(200)}\n- new one\n  second line\n`;
  assert.equal(fitNewest(f, 40), '# T\n…\n- new one\n  second line');
});

test('memoryBudget: a newest entry longer than the budget is cut to fit', () => {
  const out = fitNewest(`# T\n\n- ${'y'.repeat(500)}\n`, 100);
  assert.ok(out.length <= 100);
  assert.ok(out.startsWith('# T\n…\n- yyy'));
});

test('memoryBudget: room a short part leaves goes to the parts that were cut', () => {
  const long = file('Long', 40);
  const [a, b] = fitParts([{ text: '# S\n\n- short\n', budget: 1000 }, { text: long, budget: 500 }], 1500);
  assert.equal(a, '# S\n\n- short');
  assert.ok(b.length > 500 && b.length <= 1500 - a.length);
});

test('memoryBudget: the last parts give way when the budgets pass the total', () => {
  const parts = [{ text: file('A', 40), budget: 1000 }, { text: file('B', 40), budget: 1000 }, { text: file('C', 40), budget: 1000 }];
  const out = fitParts(parts, 2100);
  assert.ok(out[0].length > 900 && out[1].length > 900);
  assert.equal(out[2], '');
  assert.ok(out.join('').length <= 2100);
});

test('memoryBudget: a file with only its title and intro is left out', () => {
  assert.equal(hasEntries('# Prefs\n\nIntro line.\n'), false);
  assert.deepEqual(fitParts([{ text: '# Prefs\n\nIntro line.\n', budget: 900 }], 1500), ['']);
});

test('memoryBudget: preferences over 5,000 characters keep their newest lines in the Dispatcher digest, and say how many are not shown', () => {
  const prefs = file('Prefs', 120, 'pref');
  assert.ok(prefs.length > 5000);
  const d = dispatcherDigest([mem('preferences.md', prefs)]);
  assert.ok(d.length <= 5000);
  assert.match(d, /- pref 119 /);
  assert.ok(!d.includes('- pref 0 '));
  assert.match(d, /… \d+ older entries in preferences\.md/);
});

test('memoryBudget: every repository note gets its share, the most recently changed first', () => {
  const prefs = file('Prefs', 120, 'pref');
  const repos = [
    mem('repos/old.md', file('old repo', 30, 'old'), '2026-01-01T00:00:00Z'),
    mem('repos/new.md', file('new repo', 30, 'new'), '2026-11-28T00:00:00Z'),
  ];
  const d = dispatcherDigest([mem('preferences.md', prefs), ...repos]);
  assert.ok(d.length <= 5000);
  assert.ok(d.indexOf('# new repo') > 0 && d.indexOf('# old repo') > d.indexOf('# new repo'));
  assert.match(d, /- new 29 /);
  assert.match(d, /- old 29 /);
});

test('memoryBudget: a Worker digest holds its repository first, the preferences, and the index of both, in 4,000 characters (T-0670)', () => {
  const files = [
    mem('preferences.md', file('Prefs', 60, 'pref')), mem('repos/app.md', file('app repo', 60, 'note')), mem('repos/other.md', file('other repo', 5, 'far')),
    topic('preferences/ui.md', 'Screens. Read before one.', 'Few words'), topic('repos/app/tests.md', 'Checks. Read before tests.', 'Run e2e'), topic('repos/other/tests.md', 'Not ours.', 'x'),
  ];
  const d = workerDigest(files, 'app');
  assert.ok(d.length <= DIGEST_MAX.worker);
  assert.ok(d.indexOf('- note 59 ') < d.indexOf('- pref 59 ') && d.indexOf('- note 59 ') > 0);
  assert.match(d, /- preferences\/ui\.md: Screens\. Read before one\.\n- repos\/app\/tests\.md: Checks\. Read before tests\./);
  assert.doesNotMatch(d, /other|Few words|Run e2e/);
  assert.equal(workerDigest([mem('preferences.md', '# Prefs\n\nIntro line.\n')], null), '');
});

test('memoryBudget: every repository has its core and its topics in the Dispatcher digest (T-0670)', () => {
  const d = dispatcherDigest([mem('preferences.md', file('Prefs', 3, 'pref')), mem('repos/a.md', file('a', 3, 'aa')), topic('repos/b/code.md', 'How b works. Read before changing it.', 'Hidden fact')]);
  assert.match(d, /- pref 2 [\s\S]*- aa 2 [\s\S]*Not shown here\.[\s\S]*- repos\/b\/code\.md: How b works/);
  assert.doesNotMatch(d, /Hidden fact|…/);
});

test('memoryBudget: a repository whose core has no room left is named (T-0670)', () => {
  const files = [mem('preferences.md', file('Prefs', 120, 'pref')), ...Array.from({ length: 9 }, (_, i) => mem(`repos/r${i}.md`, file(`r${i}`, 30), `2026-11-0${i + 1}`))];
  const d = dispatcherDigest(files);
  assert.ok(d.length <= DIGEST_MAX.dispatcher);
  assert.match(d, /Core rules not shown, open before work there: repos\/r\d\.md/);
  for (let i = 0; i < 9; i++) assert.ok(d.includes(`# r${i}\n`) || d.includes(`repos/r${i}.md`) || / more in repos\//.test(d), `r${i}`);
});

test('memoryBudget: a helper gets the core and the topic entries on its question, not the index (T-0670)', () => {
  const files = [
    mem('preferences.md', file('Prefs', 3, 'pref')),
    topic('preferences/ui.md', 'Screens.', 'Buttons show an icon only _(2026-12-01)_', 'Dark theme first _(2026-12-01)_'),
    topic('repos/app/tests.md', 'Checks.', 'Buttons need an e2e flow _(2026-12-01)_'), topic('repos/other/tests.md', 'Checks.', 'Buttons elsewhere _(2026-12-01)_'),
  ];
  const d = helperDigest(files, 'app', ['buttons'], new Date('2026-12-02T00:00:00Z'));
  assert.match(d, /- pref 2 /);
  assert.match(d, /- \(preferences\/ui\.md\) Buttons show an icon only/);
  assert.match(d, /Buttons need an e2e flow/);
  assert.doesNotMatch(d, /Dark theme|elsewhere|Not shown here/);
});

test('memoryBudget: a line is dated by its stamp, else by its monthly file', () => {
  assert.equal(lineDate('preferences.md', '- x _(2026-11-02, source: T-1)_'), '2026-11-02');
  assert.equal(lineDate('tasks/2026-10.md', '- T-1 done'), '2026-10-15');
  assert.equal(lineDate('notes.md', '- x'), null);
});

test('memoryBudget: recency adds up to a point, halved every 30 days', () => {
  const now = new Date('2026-11-29T12:00:00Z');
  assert.ok(recencyBonus('2026-11-29', now) > 0.98);
  assert.ok(Math.abs(recencyBonus('2026-10-30', now) - 0.5) < 0.02);
  assert.equal(recencyBonus(null, now), 0);
});

test('memoryBudget: among equal matches the newer line comes first', () => {
  const now = new Date('2026-11-29T00:00:00Z');
  const hits = [
    { path: 'notes.md', text: '- a _(2026-01-01)_', score: 2 },
    { path: 'notes.md', text: '- b _(2026-11-28)_', score: 2 },
    { path: 'notes.md', text: '- c _(2026-01-01)_', score: 4 },
  ];
  assert.deepEqual(rankHits(hits, now).map((h) => h.text[2]), ['c', 'b', 'a']);
});

test('memoryBudget: task lines past the cap come after every other file', () => {
  const now = new Date('2026-11-29T00:00:00Z');
  const tasks = Array.from({ length: 6 }, (_, i) => ({ path: 'tasks/2026-11.md', text: `- T-${i} _(2026-11-28)_`, score: 6 }));
  const hits = [...tasks, { path: 'repos/app.md', text: '- note', score: 2 }, { path: 'preferences.md', text: '- pref', score: 3 }];
  const top = rankHits(hits, now, 3).slice(0, 5).map((h) => h.path);
  assert.deepEqual(top, ['tasks/2026-11.md', 'tasks/2026-11.md', 'tasks/2026-11.md', 'preferences.md', 'repos/app.md']);
  assert.equal(rankHits(hits, now, 3).length, hits.length);
});

test('memoryBudget: the list label is characters over budget, or none', () => {
  assert.equal(budgetLabel(2431, 2500), '2,431/2,500');
  assert.equal(budgetLabel(10, null), null);
});

test('memoryBudget: the parts joined with blank lines stay within the total', () => {
  const repos = Array.from({ length: 20 }, (_, i) => mem(`repos/r${i}.md`, file(`repo ${i}`, 30), `2026-11-${String(i + 1).padStart(2, '0')}T00:00:00Z`));
  for (const total of [3000, 4000, 5000]) assert.ok(dispatcherDigest([mem('preferences.md', file('Prefs', 120)), ...repos], total).length <= total);
  const small = Array.from({ length: 20 }, (_, i) => mem(`repos/r${i}.md`, `# r${i}\n\n- one fact\n`));
  assert.ok(dispatcherDigest(small, 300).length <= 300);
});

test('memoryBudget: a file with Windows line ends is cut the same way', () => {
  const crlf = file('Prefs', 100).replace(/\n/g, '\r\n');
  assert.equal(fitNewest(crlf, 600), fitNewest(file('Prefs', 100), 600));
  assert.ok(hasEntries('# T\r\n\r\n- x\r\n'));
  assert.ok(!fitParts([{ text: crlf, budget: 900 }], 1500)[0].includes('\r'));
});

test('memoryBudget: a numbered list counts as entries', () => {
  assert.ok(hasEntries('# T\n\n1. first rule\n'));
});

test('memoryBudget: a bot\'s memory file has its budget; one kept from a removed bot has none', () => {
  assert.equal(memoryBudget('bots/ci-watch.md'), MEM_BUDGET.bot);
  assert.equal(memoryBudget('bots/ci-watch.2026-12-09.md'), null);
  assert.equal(budgetLabel(2000, memoryBudget('bots/ci-watch.md')), '2,000/1,500');
});

test('memoryBudget: a bot\'s run is told its newest entries within the budget', () => {
  const f = file('Bot ci-watch', 60).replace(/^# .*\n/, '').trim();
  assert.ok(f.length > MEM_BUDGET.bot);
  const d = botDigest(f);
  assert.ok(d.length <= MEM_BUDGET.bot);
  assert.match(d, /entry 59 /);
  assert.doesNotMatch(d, /entry 0 /);
  const small = '- flaky: test/a.test.ts _(2026-12-01)_';
  assert.equal(botDigest(small), small);
});

test('memoryBudget: lines of a withdrawn entry come after every other line, whatever their score', () => {
  const now = new Date('2026-12-16T00:00:00Z');
  const hits = [
    { path: 'preferences.md', text: '- Keep changes minimal _(2026-12-15)_', score: 9, withdrawn: true },
    { path: 'tasks/2026-12.md', text: '- T-1 done', score: 1 },
    { path: 'preferences.md', text: '- REVOKED: keep changes minimal _(2026-12-16)_', score: 5 },
  ];
  assert.deepEqual(rankHits(hits, now).map((h) => h.text[2]), ['R', 'T', 'K']);
});

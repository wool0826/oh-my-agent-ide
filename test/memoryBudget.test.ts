import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MEM_BUDGET, WORKER_DIGEST, botDigest, budgetLabel, dispatcherDigest, fitNewest, fitParts, hasEntries, inDigest, lineDate, memoryBudget, rankHits,
  recencyBonus, workerDigest,
} from '../src/shared/memoryBudget';

const file = (title: string, n: number, word = 'entry') =>
  `# ${title}\n\nIntro line.\n\n${Array.from({ length: n }, (_, i) => `- ${word} ${i} ${'x'.repeat(40)} _(2026-11-${String((i % 28) + 1).padStart(2, '0')})_`).join('\n')}\n`;

test('memoryBudget: preferences and repository notes have a budget, other files none', () => {
  assert.equal(memoryBudget('preferences.md'), MEM_BUDGET.preference);
  assert.equal(memoryBudget('repos/app.md'), MEM_BUDGET.repo);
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

test('memoryBudget: preferences over 5,000 characters keep their newest lines in the Dispatcher digest', () => {
  const prefs = file('Prefs', 120, 'pref');
  assert.ok(prefs.length > 5000);
  const d = dispatcherDigest(prefs, [], 5000);
  assert.ok(d.length <= 5000);
  assert.match(d, /- pref 119 /);
  assert.ok(!d.includes('- pref 0 '));
});

test('memoryBudget: every repository note gets its share, the most recently changed first', () => {
  const prefs = file('Prefs', 120, 'pref');
  const repos = [
    { text: file('old repo', 30, 'old'), updatedAt: '2026-01-01T00:00:00Z' },
    { text: file('new repo', 30, 'new'), updatedAt: '2026-11-28T00:00:00Z' },
  ];
  const d = dispatcherDigest(prefs, repos, 5000);
  assert.ok(d.length <= 5000);
  assert.ok(d.indexOf('# new repo') > 0 && d.indexOf('# old repo') > d.indexOf('# new repo'));
  assert.match(d, /- new 29 /);
  assert.match(d, /- old 29 /);
});

test('memoryBudget: a Worker digest holds the preferences and its repository note in 1,500 characters', () => {
  const d = workerDigest(file('Prefs', 60, 'pref'), file('app repo', 60, 'note'));
  assert.ok(d.length <= WORKER_DIGEST.total);
  assert.match(d, /- pref 59 /);
  assert.match(d, /- note 59 /);
  assert.equal(workerDigest('# Prefs\n\nIntro line.\n', ''), '');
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
  const repos = Array.from({ length: 20 }, (_, i) => ({ text: file(`repo ${i}`, 30), updatedAt: `2026-11-${String(i + 1).padStart(2, '0')}T00:00:00Z` }));
  for (const total of [3000, 4000, 5000]) assert.ok(dispatcherDigest(file('Prefs', 120), repos, total).length <= total);
  const small = Array.from({ length: 20 }, (_, i) => ({ text: `# r${i}\n\n- one fact\n`, updatedAt: '' }));
  assert.ok(dispatcherDigest('', small, 300).length <= 300);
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

test('memoryBudget: the files in the Dispatcher digest are the preferences and repository notes only', () => {
  assert.equal(inDigest('preferences.md'), true);
  assert.equal(inDigest('repos/oh-my-agent-ide.md'), true);
  for (const rel of ['bots/x.md', 'decisions/2026-12.md', 'tasks/2026-12.md', 'repos/a/b.md', 'notes.md']) assert.equal(inDigest(rel), false, rel);
});

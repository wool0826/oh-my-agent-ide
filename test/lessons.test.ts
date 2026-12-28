import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LESSON_MAX, lessonAsk, lessonDue, lessonLines, lessonsToday, LESSONS_PER_DAY, proposeRefusal, proposeReply, stuckSignals, taskCorrections } from '../src/shared/lessons';
import { sourceTag } from '../src/shared/memorySuggest';
import { ALLOW, ALLOW_TASK, DENY, type AutoAnswer, type MemorySuggestion, type Task } from '../src/shared/types';

const NOW = Date.parse('2026-11-29T12:00:00Z');

const task = (p: Partial<Task> = {}): Task => ({
  id: 'T-0001', title: 'Fix the build', prompt: 'Fix it', kind: 'code', repo: 'app', workerId: 'W-01', status: 'pr_open',
  branch: 'agent/t-0001', prUrl: 'https://github.com/o/app/pull/1', prState: 'OPEN', summary: 'Fixed', files: [],
  createdAt: '2026-11-29T09:00:00Z', updatedAt: '2026-11-29T11:00:00Z', startedAt: '2026-11-29T09:00:00Z',
  finishedAt: '2026-11-29T11:00:00Z', reviewSyncedAt: null, seenCommentIds: [],
  history: [{ status: 'running', at: '2026-11-29T09:00:00Z' }, { status: 'pr_open', at: '2026-11-29T11:00:00Z' }],
  ...p,
});

const answer = (p: Partial<AutoAnswer> = {}): AutoAnswer => ({
  id: 'a1', workerId: 'W-01', question: 'pnpm or npm?', answer: 'npm', basis: 'default', createdAt: '2026-11-29T10:00:00Z',
  corrected: { answer: 'pnpm', scope: 'once', at: '2026-11-29T10:05:00Z' }, cleared: false, ...p,
});

const card = (p: Partial<MemorySuggestion> = {}): MemorySuggestion => ({
  id: 'c1', key: 'T-0009', taskId: 'T-0009', workerId: 'W-02', repo: 'app', scope: 'repo', text: 'x', reason: '',
  source: 'T-0009 W-02 lesson', status: 'dismissed', createdAt: '2026-11-29T08:00:00Z', lesson: true, ...p,
});

test('lessons: a task that went smoothly has no signal', () => {
  assert.deepEqual(stuckSignals(task(), [], NOW), []);
});

test('lessons: CI sent back once is a signal', () => {
  assert.deepEqual(stuckSignals(task({ ciFixTotal: 1 }), [], NOW), ['ci']);
  // Older tasks only have the attempts count.
  assert.deepEqual(stuckSignals(task({ ciFixAttempts: 2 }), [], NOW), ['ci']);
});

test('lessons: going back to work after it ended is a signal', () => {
  const history: Task['history'] = [
    { status: 'running', at: '2026-11-29T09:00:00Z' }, { status: 'failed', at: '2026-11-29T09:30:00Z' },
    { status: 'running', at: '2026-11-29T10:00:00Z' }, { status: 'done', at: '2026-11-29T11:00:00Z' },
  ];
  assert.deepEqual(stuckSignals(task({ history }), [], NOW), ['rounds']);
});

test('lessons: waiting for the Dispatcher (BLOCKED) is a signal, waiting for the user is not', () => {
  const at = (on?: 'dispatcher'): Task['history'] => [
    { status: 'running', at: '2026-11-29T09:00:00Z' }, { status: 'waiting', at: '2026-11-29T09:30:00Z', ...(on ? { on } : {}) },
    { status: 'running', at: '2026-11-29T10:00:00Z' }, { status: 'pr_open', at: '2026-11-29T11:00:00Z' },
  ];
  assert.deepEqual(stuckSignals(task({ history: at('dispatcher') }), [], NOW), ['dispatcher']);
  assert.deepEqual(stuckSignals(task({ history: at() }), [], NOW), []);
});

test('lessons: a denied permission is a signal, an allowed one is not', () => {
  const perm = (answer: string) => [{ at: '2026-11-29T09:10:00Z', answeredAt: '2026-11-29T09:11:00Z', code: 'git push -f', answer }];
  assert.deepEqual(stuckSignals(task({ permissions: perm(DENY) }), [], NOW), ['denied']);
  assert.deepEqual(stuckSignals(task({ permissions: perm('Never force push') }), [], NOW), ['denied']);
  assert.deepEqual(stuckSignals(task({ permissions: perm(ALLOW) }), [], NOW), []);
  assert.deepEqual(stuckSignals(task({ permissions: perm(ALLOW_TASK) }), [], NOW), []);
  // A no given while the user was away is not theirs (T-0717).
  assert.deepEqual(stuckSignals(task({ permissions: perm(DENY).map((p) => ({ ...p, away: true as const })) }), [], NOW), []);
});

test('lessons: a correction counts only for the task\'s Worker while the task was worked on', () => {
  assert.deepEqual(stuckSignals(task(), [answer()], NOW), ['corrected']);
  // Not corrected, another Worker, or while the task sat with its PR open (another task's time).
  assert.deepEqual(stuckSignals(task(), [answer({ corrected: null })], NOW), []);
  assert.deepEqual(stuckSignals(task(), [answer({ workerId: 'W-02' })], NOW), []);
  assert.deepEqual(stuckSignals(task(), [answer({ createdAt: '2026-11-29T11:30:00Z' })], NOW), []);
  assert.equal(taskCorrections(task(), [answer(), answer({ id: 'a2', workerId: 'W-03' })], NOW).length, 1);
});

test('lessons: signals come in a fixed order', () => {
  const x = task({ ciFixTotal: 1, permissions: [{ at: '2026-11-29T09:10:00Z', answeredAt: null, code: 'rm -rf', answer: DENY }] });
  assert.deepEqual(stuckSignals(x, [answer()], NOW), ['ci', 'denied', 'corrected']);
});

const due = (p: Partial<Parameters<typeof lessonDue>[0]> = {}) =>
  lessonDue({ task: task(), signals: ['ci'], on: true, list: [], now: NOW, ...p });

test('lessons: a stuck task with a repository is judged', () => {
  assert.equal(due(), true);
});

test('lessons: no check without a signal, a repository or the setting', () => {
  assert.equal(due({ signals: [] }), false);
  assert.equal(due({ task: task({ repo: null }) }), false);
  assert.equal(due({ on: false }), false);
});

test('lessons: a task is judged once, whatever the check said', () => {
  assert.equal(due({ task: task({ lessonChecked: true }) }), false);
});

test('lessons: one card per task, a card from a decision or a running check counts', () => {
  assert.equal(due({ list: [card({ key: 'T-0001', lesson: undefined, source: 'T-0001 W-01 decision:1a2b3c4d' })] }), false);
  assert.equal(due({ busy: new Set(['T-0001']) }), false);
  assert.equal(due({ list: [card({ key: 'T-0002' })] }), true);
});

test('lessons: the daily cap counts today\'s lesson cards, answered ones too', () => {
  const today = Array.from({ length: LESSONS_PER_DAY }, (_, i) => card({ id: `c${i}`, key: `T-01${i}`, status: i ? 'saved' : 'pending' }));
  assert.equal(lessonsToday(today, NOW), LESSONS_PER_DAY);
  assert.equal(due({ list: today }), false);
  assert.equal(due({ list: today.slice(1) }), true);
});

test('lessons: yesterday\'s lessons and other cards do not count against the cap', () => {
  const day = 24 * 3600_000;
  const old = Array.from({ length: LESSONS_PER_DAY }, (_, i) => card({ id: `o${i}`, key: `T-02${i}`, createdAt: new Date(NOW - day).toISOString() }));
  const other = Array.from({ length: LESSONS_PER_DAY }, (_, i) => card({ id: `d${i}`, key: `T-03${i}`, lesson: undefined, createdAt: new Date(NOW).toISOString() }));
  assert.equal(lessonsToday([...old, ...other], NOW), 0);
  assert.equal(due({ list: [...old, ...other] }), true);
});

test('lessons: the judge reads the task, its result and each signal', () => {
  const x = task({
    ciFixTotal: 2, prChecks: { ci: 'passing', failed: ['e2e (windows)'], conflicts: false, review: null },
    permissions: [{ at: '2026-11-29T09:10:00Z', answeredAt: null, code: 'git push -f', answer: 'Never force push' }],
  });
  const lines = lessonLines(x, ['ci', 'denied', 'corrected'], [answer()]).join('\n');
  assert.match(lines, /T-0001 "Fix the build" in the app repository/);
  assert.match(lines, /Its result: Fixed/);
  assert.match(lines, /sent back to the Worker 2 time\(s\) \(failed checks: e2e \(windows\)\)/);
  assert.match(lines, /denied: git push -f, saying: Never force push/);
  assert.match(lines, /corrected it to "pnpm"/);
});

test('lessons: the judge is asked for a repository trait only', () => {
  const ask = lessonAsk('app', 'Korean').join('\n');
  assert.match(ask, /the app repository/);
  assert.match(ask, /scope is "repo"\./);
  assert.match(ask, /in Korean/);
});

test('lessons: a lesson\'s source names the task and the Worker', () => {
  assert.equal(sourceTag({ taskId: 'T-0196', workerId: 'W-14', kind: 'lesson', id: 'T-0196' }), 'T-0196 W-14 lesson');
});

const propose = (p: Partial<Parameters<typeof proposeRefusal>[0]> = {}) =>
  proposeRefusal({ on: true, task: task(), text: 'Run npm run build before the e2e tests.', list: [], known: [], now: NOW, ...p });

test('lessons: a Worker\'s lesson for its repository task is proposed', () => {
  assert.equal(propose(), null);
  assert.match(proposeReply(null), /^Proposed/);
});

test('lessons: a Worker\'s lesson needs the setting, a task and a repository', () => {
  assert.equal(propose({ on: false }), 'off');
  assert.equal(propose({ task: null }), 'noTask');
  assert.equal(propose({ task: task({ repo: null }) }), 'noRepo');
});

test('lessons: a Worker\'s lesson shares the one card per task with the task-end lesson and other cards', () => {
  assert.equal(propose({ list: [card({ key: 'T-0001' })] }), 'taken');
  assert.equal(propose({ list: [card({ key: 'T-0001', lesson: undefined, source: 'T-0001 W-01 decision:1a2b3c4d' })] }), 'taken');
  // The task-end check running right now.
  assert.equal(propose({ busy: new Set(['T-0001']) }), 'taken');
  assert.equal(propose({ list: [card({ key: 'T-0002' })] }), null);
});

test('lessons: a Worker\'s lesson counts against the same daily cap', () => {
  const today = Array.from({ length: LESSONS_PER_DAY }, (_, i) => card({ id: `c${i}`, key: `T-01${i}` }));
  assert.equal(propose({ list: today }), 'cap');
  assert.equal(propose({ list: today.slice(1) }), null);
});

test('lessons: a Worker\'s lesson already in memory, IDE or Claude Code, is not proposed', () => {
  assert.equal(propose({ known: ['Run npm run build before the e2e tests'] }), 'duplicate');
  assert.equal(propose({ known: ['- Always run `npm run build` before the e2e tests.'] }), 'duplicate');
  assert.equal(propose({ known: ['Commit subjects are imperative.'] }), null);
});

test('lessons: a progress note or a line of the wrong length is not a lesson', () => {
  assert.equal(propose({ text: 'T-0199 is done.' }), 'specific');
  assert.equal(propose({ text: 'Rebased agent/t-0199 onto main twice.' }), 'specific');
  assert.equal(propose({ text: 'Opened PR #266 and it passed.' }), 'specific');
  // Lowercase ids are something else (a flag, a part number).
  assert.equal(propose({ text: 'Pass --target w-12 to the packager on macOS.' }), null);
  assert.equal(propose({ text: 'Use npm.' }), 'short');
  assert.equal(propose({ text: 'x'.repeat(LESSON_MAX + 1) }), 'long');
});

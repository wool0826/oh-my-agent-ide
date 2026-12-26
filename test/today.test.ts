import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  NOTE_MAX, applyNotes, cleanNote, cleanNotes, cleanTopic, dayDigest, dayKey, dayStep, digestDays, noteFor,
  noteParts, notePrompt, staleTopics, stepDay, topicOf, topicSig,
  areaOf, areaTag, changeSig, changesOf, countRows, dayGroups, dayRepos, mainFiles, recentAreas, rowState, rowsOf, saysCard, whatOf,
  toMidnight, ANSWER_MAX, askingTasks, keepUnfolded, rowAnswer, rowCards,
} from '../src/shared/today';
import { ALLOW, ALLOW_TASK, DENY, type Decision, type Task } from '../src/shared/types';
import { partsAnswer } from '../src/shared/decisionParts';
import { tr } from '../src/shared/i18n';

/** A task whose change was written for its result (T-0514), so only its summary can be stale. */
const changed1 = (x: Task): Task => ({ ...x, change: { area: 'a', what: 'w', sig: changeSig(x) } });

// Local times, so the day a test means does not depend on the machine's zone.
const at = (d: number, h: number) => new Date(2026, 11, d, h).toISOString();
const NOW = new Date(2026, 11, 18, 9);
const TODAY = '2026-12-18';
const PR = 'https://github.com/o/r/pull/';

function task(id: string, patch: Partial<Task> = {}): Task {
  return {
    id, title: `title ${id}`, prompt: '', kind: 'code', repo: 'demo', workerId: 'W-01', status: 'done',
    branch: null, prUrl: null, prState: null, summary: null, files: [],
    createdAt: at(18, 1), updatedAt: at(18, 2), finishedAt: at(18, 2), reviewSyncedAt: null, seenCommentIds: [], afterTaskId: null,
    ...patch,
  };
}

test('today: a label is one trimmed line of at most 40 characters; nothing is null', () => {
  assert.equal(cleanTopic('  CI \n removal '), 'CI removal');
  assert.equal(cleanTopic('x'.repeat(60))!.length, 40);
  assert.equal(cleanTopic('   '), null);
  assert.equal(cleanTopic(3), null);
});

test('today: a task with no label takes the one of the task it follows, runs again or waited for', () => {
  const tasks = [task('T-1', { topic: 'Mascot' }), task('T-2', { parentId: 'T-1' }), task('T-3', { rerunOf: 'T-2' }), task('T-4', { afterTaskId: 'T-3' }), task('T-5')];
  const byId = (id: string) => tasks.find((x) => x.id === id);
  assert.deepEqual(tasks.map((x) => topicOf(x, byId)), ['Mascot', 'Mascot', 'Mascot', 'Mascot', null]);
});

test('today: a loop of links ends with no label', () => {
  const tasks = [task('T-1', { parentId: 'T-2' }), task('T-2', { parentId: 'T-1' })];
  assert.equal(topicOf(tasks[0], (id) => tasks.find((x) => x.id === id)), null);
});

test('today: the day groups its tasks by label, case and spaces aside; a task with none is a topic of its own', () => {
  const d = dayDigest([
    task('T-1', { topic: 'CI removal', finishedAt: at(18, 2) }),
    task('T-2', { topic: 'ci  Removal', finishedAt: at(18, 5) }),
    task('T-3', { finishedAt: at(18, 3) }),
  ], TODAY, NOW);
  assert.deepEqual(d.topics.map((t) => [t.name, t.tasks.map((x) => x.id), t.labelled]), [['ci Removal', ['T-2', 'T-1'], true], ['title T-3', ['T-3'], false]]);
});

test('today: a topic in progress comes first; the others newest first', () => {
  const d = dayDigest([
    task('T-1', { topic: 'A', finishedAt: at(18, 8) }),
    task('T-2', { topic: 'B', finishedAt: at(18, 3) }),
    task('T-3', { topic: 'C', status: 'running', finishedAt: null }),
  ], TODAY, NOW);
  assert.deepEqual(d.topics.map((t) => t.name), ['C', 'A', 'B']);
  assert.deepEqual(d.running.map((x) => x.id), ['T-3']);
});

test('today: other days, stopped, cancelled and queued tasks are left out; a merge that day counts', () => {
  const d = dayDigest([
    task('T-1', { finishedAt: at(17, 22) }),
    task('T-2', { status: 'failed', stopped: true }),
    task('T-3', { status: 'cancelled' }),
    task('T-4', { status: 'queued', finishedAt: null }),
    task('T-5', { finishedAt: at(17, 20), prUrl: `${PR}5`, prState: 'MERGED', mergedAt: at(18, 1) }),
    task('T-6', { status: 'failed', finishedAt: null, updatedAt: at(18, 4) }),
  ], TODAY, NOW);
  assert.deepEqual(d.topics.flatMap((t) => t.tasks.map((x) => x.id)).sort(), ['T-5', 'T-6']);
  assert.equal(d.merged, 1);
  assert.equal(d.done, 0);
});

test('today: a past day has no tasks in progress', () => {
  const d = dayDigest([task('T-1', { status: 'running', finishedAt: null }), task('T-2', { finishedAt: at(17, 3) })], '2026-12-17', NOW);
  assert.deepEqual(d.running, []);
  assert.deepEqual(d.topics.map((t) => t.tasks[0].id), ['T-2']);
});

test('today: the counts are tasks finished and PRs merged that day, each PR once', () => {
  const d = dayDigest([
    task('T-1', { prUrl: `${PR}1`, prState: 'MERGED', mergedAt: at(18, 3) }),
    task('T-2', { prUrl: `${PR}1`, prState: 'MERGED', mergedAt: at(18, 4), parentId: 'T-1' }),
    task('T-3', { status: 'pr_open', prUrl: `${PR}3`, prState: 'OPEN' }),
  ], TODAY, NOW);
  assert.equal(d.done, 3);
  assert.equal(d.merged, 1);
  assert.deepEqual(d.topics.find((t) => t.tasks.some((x) => x.id === 'T-1'))?.prs, [`${PR}1`]);
});

test('today: the picker offers today and each earlier day with work, newest first', () => {
  const days = digestDays([task('T-1', { finishedAt: at(16, 3) }), task('T-2', { finishedAt: at(16, 5) }), task('T-3', { finishedAt: new Date(2026, 9, 1).toISOString() })], NOW);
  assert.deepEqual(days, [TODAY, '2026-12-16']);
});

test('today: a day that failed with no end time is offered by the picker', () => {
  const days = digestDays([task('T-1', { status: 'failed', finishedAt: null, updatedAt: at(16, 3) })], NOW);
  assert.deepEqual(days, [TODAY, '2026-12-16']);
});

test('today: ‹ and › step to the next day with work, also from a day no longer listed', () => {
  const days = [TODAY, '2026-12-16', '2026-12-10'];
  assert.equal(stepDay(days, '2026-12-16', -1), '2026-12-10');
  assert.equal(stepDay(days, '2026-12-16', 1), TODAY);
  assert.equal(stepDay(days, TODAY, 1), null);
  assert.equal(stepDay(days, '2026-12-10', -1), null);
  assert.equal(stepDay(days, '2026-12-12', -1), '2026-12-10');
  assert.equal(stepDay(days, '2026-12-12', 1), '2026-12-16');
});

test('today: day keys are local and step across a month', () => {
  assert.equal(dayKey(NOW), TODAY);
  assert.equal(dayStep('2026-12-01', -1), '2026-11-30');
  assert.equal(dayStep('2026-12-31', 1), '2027-01-01');
});

test('today: the time to midnight ends at the next local day', () => {
  assert.equal(toMidnight(new Date(2026, 11, 22, 23, 59, 30)), 30_000);
  for (const now of [new Date(2026, 11, 22), new Date(2026, 11, 31, 13, 5), new Date(2026, 2, 29, 1)]) {
    const next = new Date(now.getTime() + toMidnight(now));
    assert.equal(dayKey(next), dayStep(dayKey(now), 1));
    assert.equal(next.getHours(), 0);
  }
});

test('today: a topic is stale when its tasks changed since its summary; steps of a task in progress change nothing', () => {
  const run = task('T-2', { topic: 'A', status: 'running', finishedAt: null, steps: [{ title: 'a', doneAt: null }] });
  const d = dayDigest([changed1(task('T-1', { topic: 'A', summary: 'Did it.' })), run], TODAY, NOW);
  const t = d.topics[0];
  const notes = { [t.key]: { sig: topicSig(t), text: 'x', at: at(18, 3) } };
  assert.deepEqual(staleTopics(d, notes), []);
  run.steps = [{ title: 'a', doneAt: at(18, 4) }, { title: 'b', doneAt: null }];
  assert.deepEqual(staleTopics(dayDigest([d.topics[0].tasks[1], run], TODAY, NOW), notes), []);
  const changed = dayDigest([task('T-1', { topic: 'A', summary: 'Did it again.' }), run], TODAY, NOW);
  assert.deepEqual(staleTopics(changed, notes).map((x) => x.key), [t.key]);
  assert.equal(noteFor(changed.topics[0], notes), null);
});

test('today: a topic with no result yet is not sent; force sends every one with a result', () => {
  const d = dayDigest([changed1(task('T-1', { topic: 'A', summary: 'Done.' })), task('T-2', { topic: 'B', status: 'running', finishedAt: null })], TODAY, NOW);
  const a = d.topics.find((t) => t.name === 'A')!;
  const notes = { [a.key]: { sig: topicSig(a), text: 'x', at: '' } };
  assert.deepEqual(staleTopics(d, notes).map((t) => t.name), []);
  assert.deepEqual(staleTopics(d, notes, true).map((t) => t.name), ['A']);
});

test('today: only the topic\'s own ids and PR numbers become links', () => {
  const d = dayDigest([task('T-0441', { topic: 'A', prUrl: `${PR}462` })], TODAY, NOW);
  assert.deepEqual(noteParts('Gone #462 and #9 by T-0441, not T-0001.', d.topics[0]), [
    { text: 'Gone ' }, { pr: `${PR}462`, text: 'PR #462' }, { text: ' and #9 by ' }, { task: 'T-0441', text: 'T-0441' }, { text: ', not T-0001.' },
  ]);
  // Written "PR #462", it does not say PR twice.
  assert.deepEqual(noteParts('Gone (PR #462).', d.topics[0]), [{ text: 'Gone (' }, { pr: `${PR}462`, text: 'PR #462' }, { text: ').' }]);
});

test('today: the prompt names each topic by key with its tasks\' results cut short', () => {
  const d = dayDigest([task('T-1', { topic: 'A', summary: 'x'.repeat(500), prUrl: `${PR}7`, prState: 'MERGED' })], TODAY, NOW);
  const data = JSON.parse(notePrompt(d.topics).split('\n\n')[1]);
  assert.equal(data[0].key, d.topics[0].key);
  assert.equal(data[0].tasks[0].result.length, 300);
  assert.deepEqual([data[0].tasks[0].pr, data[0].tasks[0].merged, data[0].tasks[0].state], ['#7', true, 'done']);
});

test('today: an answer fills only the topics asked for, with their signature, and keeps the others', () => {
  const d = dayDigest([task('T-1', { topic: 'A', summary: 'a' }), task('T-2', { topic: 'B', summary: 'b' })], TODAY, NOW);
  const [a, b] = d.topics;
  const old = { other: { sig: 's', text: 'kept', at: '' } };
  const out = applyNotes(old, [a], { topics: [{ key: a.key, text: '**Did** A.' }, { key: b.key, text: 'not asked' }] }, 'now');
  assert.deepEqual(out, { other: old.other, [a.key]: { sig: topicSig(a), text: 'Did A.', at: 'now' } });
  assert.deepEqual(applyNotes(old, [a], 'garbage', 'now'), old);
});

test('today: a long summary is cut at a sentence end', () => {
  const s = cleanNote(`${'Word '.repeat(50).trim()}. ${'More '.repeat(80)}`)!;
  assert.ok(s.length <= NOTE_MAX);
  assert.ok(s.endsWith('.'));
  assert.equal(cleanNote(''), null);
  assert.equal(cleanNote('**Set** `max_turns` and __init__ in *one* go.'), 'Set max_turns and __init__ in *one* go.');
});

test('today: saved notes are read tolerantly and old days are dropped', () => {
  const notes = cleanNotes({
    [TODAY]: { a: { sig: 's', text: 't', at: 'x', extra: 1 }, b: { sig: 1 }, c: null },
    '2026-01-01': { a: { sig: 's', text: 't', at: 'x' } },
    junk: { a: { sig: 's', text: 't', at: 'x' } },
    '2026-12-17': 'no',
  }, NOW);
  assert.deepEqual(notes, { [TODAY]: { a: { sig: 's', text: 't', at: 'x' } } });
  assert.deepEqual(cleanNotes(undefined, NOW), {});
});

test('today: a local-only merge counts as merged, changes the signature, and its result loses the line about its branch', () => {
  const x = task('T-1', { topic: 'Trash', branch: 'agent/t-1', summary: 'Added the trash. The work is on branch agent/t-1; merge it with `git merge agent/t-1` on main.' });
  const before = topicSig(dayDigest([x], TODAY, NOW).topics[0]);
  const merged = { ...x, mergeCommit: 'a'.repeat(40), mergedAt: at(18, 3) };
  const d = dayDigest([merged], TODAY, NOW);
  assert.notEqual(topicSig(d.topics[0]), before);
  assert.equal(d.merged, 1);
  assert.equal(rowState(merged), 'merged');
  const data = JSON.parse(notePrompt(d.topics).split('\n\n')[1]);
  assert.deepEqual([data[0].tasks[0].merged, data[0].tasks[0].commit, data[0].tasks[0].result], [true, 'aaaaaaa', 'Added the trash.']);
});

test('today: the line about the merge queue goes from a merged result too, in both languages (T-0601)', () => {
  for (const lang of ['en', 'ko'] as const) {
    const said = tr(lang, 'res.localQueued', { branch: 'agent/t-1', base: 'main' });
    const x = task('T-1', { topic: 'Trash', branch: 'agent/t-1', summary: `Added the trash. ${said}`, mergeCommit: 'a'.repeat(40), mergedAt: at(18, 3) });
    const data = JSON.parse(notePrompt(dayDigest([x], TODAY, NOW).topics).split('\n\n')[1]);
    assert.equal(data[0].tasks[0].result, 'Added the trash.', lang);
  }
});

test('today: queued tasks join their topic today, after its work, and stay out of its summary', () => {
  const d = dayDigest([
    task('T-1', { topic: 'A', summary: 'a' }),
    task('T-2', { topic: 'A', status: 'queued', finishedAt: null }),
    task('T-3', { topic: 'B', status: 'blocked', finishedAt: null }),
  ], TODAY, NOW);
  assert.deepEqual(d.topics.map((t) => [t.name, t.tasks.map((x) => x.id), t.waiting.map((x) => x.id)]), [['A', ['T-1'], ['T-2']], ['B', [], ['T-3']]]);
  assert.deepEqual(rowsOf(d.topics[0]).map((x) => x.id), ['T-1', 'T-2']);
  assert.equal(dayDigest([task('T-2', { topic: 'A', status: 'queued' })], '2026-12-17', NOW).topics.length, 0);
});

test('today: the answer gives each asked task its change, cleaned, with the result it was written from', () => {
  const d = dayDigest([task('T-1', { topic: 'A', summary: 'a' }), task('T-2', { topic: 'B', summary: 'b' })], TODAY, NOW);
  const [a] = d.topics;
  const out = changesOf([a], { topics: [{ key: a.key, text: 't', tasks: [{ id: 'T-1', area: ' "Today view" ', what: 'Card grid.' }, { id: 'T-2', area: 'X', what: 'not asked' }] }] });
  assert.deepEqual([...out], [['T-1', { area: 'Today view', what: 'Card grid', sig: changeSig(a.tasks[0]) }]]);
  assert.equal(changesOf([a], 'garbage').size, 0);
});

test('today: a topic is stale while a task with a result has no change for it; the Dispatcher\'s area wins', () => {
  const x = task('T-1', { topic: 'A', summary: 'a' });
  const d = dayDigest([x], TODAY, NOW);
  const notes = { [d.topics[0].key]: { sig: topicSig(d.topics[0]), text: 's', at: '' } };
  assert.equal(staleTopics(d, notes).length, 1);
  x.change = { area: 'Pass', what: 'W', sig: changeSig(x) };
  assert.equal(staleTopics(d, notes).length, 0);
  assert.deepEqual([areaOf(x), whatOf(x)], ['Pass', 'W']);
  x.area = 'Given';
  assert.equal(areaOf(x), 'Given');
  assert.equal(whatOf(task('T-2')), 'title T-2');
});

test('today: a change phrase that names a task id gives way to the title; an area tag that repeats the card name is dropped', () => {
  const x = task('T-1', { change: { area: 'CI removal', what: 'What T-0003', sig: '' } });
  assert.equal(whatOf(x), 'title T-1');
  x.change = { area: 'CI removal', what: 'Drop the T-shirt sizes', sig: '' };
  assert.equal(whatOf(x), 'Drop the T-shirt sizes');
  x.change = { area: 'CI removal', what: 'Bump the T-800 parser', sig: '' };
  assert.equal(whatOf(x), 'Bump the T-800 parser');
  assert.equal(areaTag(x, 'CI Removal '), null);
  assert.equal(areaTag(x, 'Mascot'), 'CI removal');
  assert.equal(areaTag(task('T-2'), 'Mascot'), null);
});

test('today: a repository\'s recent areas are offered most used first', () => {
  const ch = (area: string) => ({ change: { area, what: 'w', sig: '' } });
  const tasks = [task('T-1', ch('Today view')), task('T-2', ch('Sidebar')), task('T-3', ch('Today view')), task('T-4', { ...ch('Old'), updatedAt: '2026-10-01T00:00:00Z' }), task('T-5', { ...ch('Other'), repo: 'x' })];
  assert.deepEqual(recentAreas(tasks, ['demo'], NOW), { demo: ['Today view', 'Sidebar'] });
});

test('today: main files leave out tests, docs, translations and pictures, as their last two path parts', () => {
  const files = ['src/renderer/ui/today.ts', 'test/today.test.ts', 'docs/decisions/T-1.md', 'src/shared/i18n/sidebar.ts', 'src/shared/today.ts', 'test/e2e/visual/a.png', 'src/renderer/styles.css', 'src/main/today.ts'];
  assert.deepEqual(mainFiles(files), { files: ['ui/today.ts', 'shared/today.ts', 'renderer/styles.css'], more: 1 });
  assert.deepEqual(mainFiles(null), { files: [], more: 0 });
});

test('today: the cards group by topic or by repository and area, filtered to one repository; counts by state', () => {
  const ch = (area: string) => ({ change: { area, what: 'w', sig: '' } });
  const d = dayDigest([
    task('T-1', { topic: 'A', ...ch('View'), prUrl: `${PR}1`, prState: 'MERGED', mergedAt: at(18, 3) }),
    task('T-2', { topic: 'B', ...ch('View'), kind: 'other' }),
    task('T-3', { topic: 'B', repo: 'other', status: 'running', finishedAt: null }),
    task('T-4', { topic: 'A', status: 'queued', finishedAt: null }),
  ], TODAY, NOW);
  // T-3 is in progress: a row of the Running list only; its card still says something runs.
  assert.deepEqual(dayGroups(d, 'topic', null).map((g) => [g.name, g.rows.map((x) => x.id), g.running]), [['B', ['T-2'], true], ['A', ['T-1', 'T-4'], false]]);
  assert.deepEqual(dayGroups(d, 'topic', 'other'), []);
  assert.deepEqual(dayGroups(d, 'area', null).map((g) => [g.repo, g.area, g.rows.map((x) => x.id)]), [['demo', 'View', ['T-2', 'T-1']], ['demo', null, ['T-4']]]);
  assert.deepEqual(countRows(d.topics.flatMap(rowsOf)), { merged: 1, review: 0, running: 1, ask: 0, failed: 0, paused: 0, queued: 1, doc: 1 });
  assert.deepEqual(dayRepos(d), ['other', 'demo']);
});

test('today: an open PR and a failed task are counted, and neither as finished', () => {
  const list = [task('T-1', { status: 'pr_open', prUrl: `${PR}1`, prState: 'OPEN' }), task('T-2', { status: 'failed' }), task('T-3', { status: 'pr_open', kind: 'other', prUrl: `${PR}3`, prState: 'OPEN' })];
  assert.deepEqual(list.map((x) => rowState(x)), ['review', 'failed', 'review']);
  const c = countRows(list);
  assert.deepEqual([c.review, c.failed, c.merged], [2, 1, 0]);
});

test('today: the only row of a card leaves its name to the head, any other row says what it is', () => {
  const x = task('T-1', { title: 'Search speed' });
  assert.equal(saysCard(x, 'search speed ', 1), true);
  assert.equal(saysCard(x, 'Search speed', 2), false);
  assert.equal(saysCard(x, 'Search', 1), false);
});

// The cards on a row and the answer it keeps (T-0581).
const card = (id: string, patch: Partial<Decision> = {}): Decision => ({
  id, source: 'question', workerId: 'W-01', taskId: 'T-1', title: 'Q', detail: '', code: null, options: [{ label: 'Yes' }, { label: 'No' }],
  questionKey: 'Q', status: 'pending', answer: null, createdAt: at(18, 3), answeredAt: null, ...patch,
});
const answered = (id: string, answer: string, patch: Partial<Decision> = {}) => card(id, { status: 'answered', answer, answeredAt: at(18, 4), ...patch });
const running = (id: string, patch: Partial<Task> = {}) => task(id, { status: 'running', finishedAt: null, ...patch });

test('today: a row has the cards that wait on its task, and a mock-up\'s row the card that picks from it', () => {
  const list = [card('D-1'), answered('D-2', 'Yes'), card('D-3', { taskId: 'T-2' }), card('D-4', { source: 'dispatcher', workerId: null, taskId: null, mockupTask: 'T-9' }), card('D-5', { source: 'dispatcher', workerId: null, taskId: null })];
  assert.deepEqual(rowCards(task('T-1'), list).map((d) => d.id), ['D-1']);
  assert.deepEqual(rowCards(task('T-9'), list).map((d) => d.id), ['D-4']);
  assert.deepEqual(rowCards(task('T-5'), list), []);
  assert.deepEqual([...askingTasks(list)].sort(), ['T-1', 'T-2', 'T-9']);
});

test('today: a row whose card waits is in the ask state and counted so, whatever its task is doing', () => {
  const pr = task('T-1', { status: 'pr_open', prUrl: `${PR}1`, prState: 'OPEN' });
  assert.equal(rowState(pr), 'review');
  assert.equal(rowState(pr, true), 'ask');
  assert.equal(rowState(task('T-2', { kind: 'other' }), true), 'ask');
  assert.equal(rowState(task('T-3', { prUrl: `${PR}3`, prState: 'MERGED', mergedAt: at(18, 2) }), true), 'ask', 'a card waits on a merged task too');
  assert.deepEqual(countRows([pr, task('T-2', { kind: 'other' })], (x) => x.id === 'T-1'), { merged: 0, review: 0, running: 0, ask: 1, failed: 0, paused: 0, queued: 0, doc: 1 });
});

test('today: an unfolded row stays unfolded while its task has a card, and folds once it has none', () => {
  assert.deepEqual([...keepUnfolded(new Set(['T-1', 'T-2']), new Set(['T-2', 'T-3']))], ['T-2']);
  assert.deepEqual([...keepUnfolded(new Set(), new Set(['T-2']))], []);
});

test('today: the answer chip is the row\'s last answer of the day, by a button\'s name or its own words', () => {
  const x = running('T-1');
  assert.deepEqual(rowAnswer(x, [answered('D-1', 'Yes')], TODAY), { id: 'D-1', key: null, text: 'Yes', full: 'Yes' });
  assert.equal(rowAnswer(x, [answered('D-1', 'Yes'), answered('D-2', 'No', { answeredAt: at(18, 5) })], TODAY)?.text, 'No');
  assert.equal(rowAnswer(x, [answered('D-1', ALLOW, { source: 'permission' })], TODAY)?.key, 'allowOnce');
  assert.equal(rowAnswer(x, [answered('D-1', ALLOW_TASK, { source: 'permission' })], TODAY)?.key, 'allowTask');
  assert.equal(rowAnswer(x, [answered('D-1', DENY, { source: 'permission' })], TODAY)?.key, 'deny');
  assert.equal(rowAnswer(x, [answered('D-1', ALLOW, { source: 'plan' })], TODAY)?.key, 'plan.approve');
  assert.equal(rowAnswer(x, [answered('D-1', DENY, { source: 'plan' })], TODAY)?.key, 'deny');
  assert.deepEqual(rowAnswer(x, [answered('D-1', 'Change step 2', { source: 'plan' })], TODAY), { id: 'D-1', key: null, text: 'Change step 2', full: 'Change step 2' });
});

test('today: a long answer is cut on the chip and whole in its tooltip; several questions show each answer', () => {
  const long = `One  two\nthree ${'x'.repeat(60)}`;
  const a = rowAnswer(running('T-1'), [answered('D-1', long)], TODAY)!;
  assert.equal(a.text.length, ANSWER_MAX);
  assert.ok(a.text.endsWith('…') && a.text.startsWith('One two three'));
  assert.equal(a.full, long.replace(/\s+/g, ' '));
  const parts = [{ key: 'L3', question: 'Gap', options: [], answer: 'A' }, { key: 'L4', question: 'Text', options: [], answer: 'X' }];
  assert.equal(rowAnswer(running('T-1'), [answered('D-1', 'L3: A\nL4: X', { parts })], TODAY)?.text, 'A · X');
  assert.equal(rowAnswer(running('T-1'), [answered('D-1', partsAnswer(parts, 'After lunch'), { parts })], TODAY)?.text, 'A · X · After lunch', 'with the note sent along');
});

test('today: no chip while a card waits, on another day, or once the task has ended; a mock-up\'s pick stays on its done row', () => {
  const x = running('T-1');
  assert.equal(rowAnswer(x, [], TODAY), null);
  assert.equal(rowAnswer(x, [answered('D-1', 'Yes'), card('D-2')], TODAY), null);
  assert.equal(rowAnswer(x, [answered('D-1', 'Yes', { answeredAt: at(17, 4) })], TODAY), null);
  assert.equal(rowAnswer(x, [answered('D-1', 'Yes')], '2026-12-19'), null);
  assert.equal(rowAnswer(task('T-1'), [answered('D-1', 'Yes')], TODAY), null, 'a done task shows its result');
  assert.equal(rowAnswer(task('T-1', { prUrl: `${PR}1`, prState: 'MERGED', mergedAt: at(18, 5) }), [answered('D-1', 'Yes')], TODAY), null);
  const pick = answered('D-1', 'B', { source: 'dispatcher', workerId: null, taskId: null, mockupTask: 'T-9' });
  assert.equal(rowAnswer(task('T-9', { kind: 'other' }), [pick], TODAY)?.text, 'B');
});

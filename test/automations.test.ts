import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appsPr, atLimit, autoTitle, choiceOf, clampPerDay, countRun, editedAutomation, eventContext, eventWatches, freshEvents, automationMessage, hasOwnName, isDue, matchesEvent, nextRun, normalizeTrigger, needsLogin, parseEvents, parseTime, runsToday, SEEN_MAX, watchArgs, type AutoEvent, type EventWatch, type Look } from '../src/shared/automations';
import type { Automation, Repo, Task } from '../src/shared/types';

test('a time of day is read loosely and written as HH:MM', () => {
  assert.equal(parseTime('9'), '09:00');
  assert.equal(parseTime(' 9:5 '), '09:05');
  assert.equal(parseTime('18.30'), '18:30');
  assert.equal(parseTime('24:00'), null);
  assert.equal(parseTime('9:60'), null);
  assert.equal(parseTime('morning'), null);
});

test('a daily automation runs today if its time is still ahead, else tomorrow', () => {
  const daily = { kind: 'daily' as const, time: '09:00', weekdays: false };
  // Wednesday 2026-11-18
  assert.deepEqual(nextRun(daily, new Date(2026, 10, 18, 8, 0)), new Date(2026, 10, 18, 9, 0));
  assert.deepEqual(nextRun(daily, new Date(2026, 10, 18, 9, 0)), new Date(2026, 10, 19, 9, 0));
  assert.deepEqual(nextRun(daily, new Date(2026, 10, 18, 23, 59)), new Date(2026, 10, 19, 9, 0));
});

test('on weekdays only, Saturday and Sunday are skipped', () => {
  const wk = { kind: 'daily' as const, time: '09:00', weekdays: true };
  // Friday 2026-11-20 after its time: Monday the 23rd
  assert.deepEqual(nextRun(wk, new Date(2026, 10, 20, 10, 0)), new Date(2026, 10, 23, 9, 0));
  // Saturday morning: still Monday
  assert.deepEqual(nextRun(wk, new Date(2026, 10, 21, 7, 0)), new Date(2026, 10, 23, 9, 0));
});

test('an event trigger has no next run and is never due by the clock', () => {
  assert.equal(nextRun({ kind: 'merged' }, new Date()), null);
  assert.equal(isDue({ enabled: true, trigger: { kind: 'merged' }, nextRunAt: null }, new Date()), false);
});

test('due means switched on and past its time', () => {
  const now = new Date(2026, 10, 18, 9, 0, 30);
  const trigger = { kind: 'daily' as const, time: '09:00', weekdays: false };
  assert.equal(isDue({ enabled: true, trigger, nextRunAt: new Date(2026, 10, 18, 9, 0).toISOString() }, now), true);
  assert.equal(isDue({ enabled: false, trigger, nextRunAt: new Date(2026, 10, 18, 9, 0).toISOString() }, now), false);
  assert.equal(isDue({ enabled: true, trigger, nextRunAt: new Date(2026, 10, 19, 9, 0).toISOString() }, now), false);
});

test('the title is the first line, and the message carries what set it off', () => {
  assert.equal(autoTitle('Check outdated dependencies\nand open one PR'), 'Check outdated dependencies');
  assert.equal(autoTitle('x'.repeat(80)).length, 48);
  assert.equal(hasOwnName({ title: 'Check outdated dependencies', prompt: 'Check outdated dependencies\nand open one PR' }), false);
  assert.equal(hasOwnName({ title: 'Deps', prompt: 'Check outdated dependencies' }), true);
  assert.equal(automationMessage({ title: 'Deps', prompt: ' Check them. ' }), '[Automation: Deps]\nCheck them.');
  assert.equal(automationMessage({ title: 'Notes', prompt: 'Update the notes.' }, 'PR https://x/pull/1 was merged.'), '[Automation: Notes]\nPR https://x/pull/1 was merged.\nUpdate the notes.');
});

const base: Automation = {
  id: 'a1', title: 'Check the build', prompt: 'Check the build\nand say what broke', trigger: { kind: 'daily', time: '09:00', weekdays: true },
  enabled: false, lastRunAt: '2026-11-24T00:00:00.000Z', lastRunChatId: 'c1', nextRunAt: '2026-11-25T00:00:00.000Z', createdAt: '2026-11-01T00:00:00.000Z',
};

test('an edited automation keeps its switch and its last run, and its name follows the text', () => {
  const now = new Date(2026, 10, 25, 8, 0);
  const e = editedAutomation(base, '  Check the tests\nand the lint  ', { kind: 'daily', time: '09:00', weekdays: true }, now);
  assert.equal(e.prompt, 'Check the tests\nand the lint');
  assert.equal(e.title, 'Check the tests');
  assert.deepEqual([e.id, e.enabled, e.lastRunAt, e.lastRunChatId, e.createdAt], [base.id, false, base.lastRunAt, 'c1', base.createdAt]);
  // The same time: the run already worked out stays, so saving does not skip or repeat one.
  assert.equal(e.nextRunAt, base.nextRunAt);
  // An older one stored without the weekdays switch is the same as one with it off.
  const old = { ...base, trigger: { kind: 'daily', time: '09:00' } } as unknown as Automation;
  assert.equal(editedAutomation(old, base.prompt, { kind: 'daily', time: '09:00', weekdays: false }, now).nextRunAt, base.nextRunAt);
});

test('a name given by hand stays when the text changes', () => {
  const named = { ...base, title: 'Morning check' };
  assert.equal(editedAutomation(named, 'Something else', named.trigger, new Date()).title, 'Morning check');
});

test('a changed trigger works out the next run again', () => {
  const now = new Date(2026, 10, 25, 8, 0);
  const later = editedAutomation(base, base.prompt, { kind: 'daily', time: '10:30', weekdays: true }, now);
  assert.equal(later.nextRunAt, new Date(2026, 10, 25, 10, 30).toISOString());
  const everyDay = editedAutomation(base, base.prompt, { kind: 'daily', time: '09:00', weekdays: false }, now);
  assert.equal(everyDay.nextRunAt, new Date(2026, 10, 25, 9, 0).toISOString());
  const merged = editedAutomation(base, base.prompt, { kind: 'merged' }, now);
  assert.deepEqual([merged.trigger, merged.nextRunAt], [{ kind: 'merged' }, null]);
  const back = editedAutomation(merged, base.prompt, { kind: 'daily', time: '07:00', weekdays: false }, now);
  assert.equal(back.nextRunAt, new Date(2026, 10, 26, 7, 0).toISOString());
});

test('a weekly automation runs on its weekday at its time, a week on once that has passed', () => {
  const mon9 = { kind: 'weekly' as const, time: '09:00', day: 1 };
  // 2026-11-25 is a Wednesday.
  assert.equal(nextRun(mon9, new Date(2026, 10, 25, 12, 0))!.toString(), new Date(2026, 10, 30, 9, 0).toString());
  assert.equal(nextRun(mon9, new Date(2026, 10, 30, 8, 0))!.toString(), new Date(2026, 10, 30, 9, 0).toString());
  assert.equal(nextRun(mon9, new Date(2026, 10, 30, 9, 0))!.toString(), new Date(2026, 11, 7, 9, 0).toString());
});

test('every N hours runs N hours after the last time', () => {
  const at = new Date(2026, 10, 25, 10, 30);
  assert.equal(nextRun({ kind: 'every', hours: 6 }, at)!.getTime(), at.getTime() + 6 * 3_600_000);
});

test('a trigger is cleaned up, and a wrong field says which', () => {
  assert.deepEqual(normalizeTrigger({ kind: 'weekly', time: '9', day: 3 }), { kind: 'weekly', time: '09:00', day: 3 });
  assert.deepEqual(normalizeTrigger({ kind: 'weekly', time: '9', day: 7 }), { error: 'badDay' });
  assert.deepEqual(normalizeTrigger({ kind: 'every', hours: 0 }), { error: 'badHours' });
  assert.deepEqual(normalizeTrigger({ kind: 'every', hours: 25 }), { error: 'badHours' });
  assert.deepEqual(normalizeTrigger({ kind: 'issueLabel', label: '  ' }), { error: 'badLabel' });
  assert.deepEqual(normalizeTrigger({ kind: 'ciFailed', repo: ' demo ', branch: ' main ' }), { kind: 'ciFailed', repo: 'demo', branch: 'main' });
  assert.deepEqual(normalizeTrigger({ kind: 'reviewRequested', repo: '', branch: 'x' }), { kind: 'reviewRequested', repo: undefined });
  assert.deepEqual(normalizeTrigger({ kind: 'merged' }), { kind: 'merged' });
  assert.deepEqual(normalizeTrigger({ kind: 'hourly' } as never), { error: 'badKind' });
});

test('the menu choice of a trigger tells daily from weekdays', () => {
  assert.equal(choiceOf({ kind: 'daily', time: '09:00', weekdays: true }), 'weekdays');
  assert.equal(choiceOf({ kind: 'daily', time: '09:00', weekdays: false }), 'daily');
  assert.equal(choiceOf({ kind: 'ciFailed' }), 'ciFailed');
});

test('a limit a day is 1 to 24, or none', () => {
  assert.equal(clampPerDay(3), 3);
  assert.equal(clampPerDay('5'), 5);
  assert.equal(clampPerDay(99), 24);
  assert.equal(clampPerDay(0), null);
  assert.equal(clampPerDay(''), null);
  assert.equal(clampPerDay(null), null);
});

test('runs are counted per local day, and the limit is reached at the count', () => {
  const now = new Date(2026, 10, 25, 12, 0);
  let a: { runs?: { day: string; n: number }; maxPerDay: number | null } = { maxPerDay: 2 };
  a = { ...a, runs: countRun(a, now) };
  assert.equal(runsToday(a, now), 1);
  assert.equal(atLimit(a, now), false);
  a = { ...a, runs: countRun(a, now) };
  assert.equal(atLimit(a, now), true);
  const tomorrow = new Date(2026, 10, 26, 0, 1);
  assert.equal(runsToday(a, tomorrow), 0);
  assert.equal(atLimit(a, tomorrow), false);
  assert.equal(atLimit({ ...a, maxPerDay: null }, now), false);
});

const own = (...urls: string[]) => (pr: { url: string }) => urls.includes(pr.url);
/** The events of a look. */
const read = (...args: Parameters<typeof parseEvents>) => parseEvents(...args).rows.filter((r) => r.is === 'event').map((r) => r.ev);
/** A look that listed all there is. */
const all = (...events: AutoEvent[]): Look => ({ rows: events.map((e) => ({ ev: e, is: 'event' })), lowest: 0 });
/** What each look in turn sets off: the numbers or ids. `from`: what was seen before them. */
function looks(w: EventWatch, rows: object[][], from?: Parameters<typeof freshEvents>[0], isOwn?: Parameters<typeof parseEvents>[2]): string[][] {
  let seen = from;
  return rows.map((r) => { const x = freshEvents(seen, parseEvents(w, JSON.stringify(r), isOwn)); seen = x.seen; return x.fresh.map((e) => e.id); });
}
/** Open alerts, issues or PRs `from` down to `to`, as a look lists them: the newest 30. */
const down = (from: number, to: number, ...without: number[]) => Array.from({ length: from - to + 1 }, (_, i) => from - i).filter((n) => !without.includes(n)).slice(0, 30)
  .map((n) => ({ number: n, title: `No. ${n}`, url: `u${n}`, html_url: `u${n}`, baseRefName: 'main' }));

const ev = (over: Partial<AutoEvent> = {}): AutoEvent => ({ kind: 'ciFailed', repo: 'demo', id: '1', branch: 'main', ...over });

test('an event sets off a trigger of its kind, in the repository and branch it names', () => {
  assert.equal(matchesEvent({ kind: 'ciFailed' }, ev()), true);
  assert.equal(matchesEvent({ kind: 'ciFailed', repo: 'demo', branch: 'main' }, ev()), true);
  assert.equal(matchesEvent({ kind: 'ciFailed', repo: 'other' }, ev()), false);
  assert.equal(matchesEvent({ kind: 'ciFailed', branch: 'dev' }, ev()), false);
  assert.equal(matchesEvent({ kind: 'prOpened' }, ev()), false);
  assert.equal(matchesEvent({ kind: 'daily', time: '09:00', weekdays: false }, ev()), false);
});

test('an issue sets off a label trigger only with that label, in any case', () => {
  const issue = ev({ kind: 'issueLabel', labels: ['Bug', 'ui'] });
  assert.equal(matchesEvent({ kind: 'issueLabel', label: 'bug' }, issue), true);
  assert.equal(matchesEvent({ kind: 'issueLabel', label: 'docs' }, issue), false);
});

test('the Dispatcher is told what set an automation off', () => {
  const s = eventContext(ev({ url: 'https://github.com/o/demo/actions/runs/1', title: 'Add tax' }));
  assert.match(s, /CI failed: https:\/\/github\.com\/o\/demo\/actions\/runs\/1 \("Add tax"\) \(repository demo, branch main\)/);
  assert.match(eventContext(ev({ kind: 'issueLabel', branch: undefined, labels: ['bug'] })), /has the label bug \(repository demo\)/);
});

test('each event kind is watched once per repository; no repository means every one', () => {
  const on = (trigger: Automation['trigger']) => ({ enabled: true, trigger });
  const w = eventWatches([
    on({ kind: 'ciFailed', repo: 'demo' }), on({ kind: 'ciFailed', repo: 'demo', branch: 'dev' }), on({ kind: 'prOpened' }),
    on({ kind: 'merged' }), on({ kind: 'issueLabel', repo: 'demo', label: 'bug' }), on({ kind: 'reviewRequested', repo: 'gone' }),
    { enabled: false, trigger: { kind: 'reviewRequested' } }, on({ kind: 'daily', time: '09:00', weekdays: false }),
  ], ['demo', 'web']);
  assert.deepEqual(w, [
    { kind: 'ciFailed', repo: 'demo' }, { kind: 'prOpened', repo: 'demo' }, { kind: 'prOpened', repo: 'web' },
    { kind: 'issueLabel', repo: 'demo', label: 'bug' },
  ]);
});

test('the first look only takes note; later ones bring what is new', () => {
  const first = freshEvents(undefined, all(ev({ id: '1' }), ev({ id: '2' })));
  assert.deepEqual(first, { fresh: [], seen: { ids: ['1', '2'], floor: 0 } });
  const next = freshEvents(first.seen, all(ev({ id: '3' }), ev({ id: '2' })));
  assert.deepEqual(next.fresh.map((e) => e.id), ['3']);
  assert.deepEqual(next.seen, { ids: ['3', '2', '1'], floor: 0 });
});

test('what is seen is kept to the newest few hundred', () => {
  const ids = Array.from({ length: SEEN_MAX + 10 }, (_, i) => String(1000 - i));
  const r = freshEvents({ ids, floor: 0 }, all(ev({ id: '1001' })));
  assert.equal(r.seen.ids.length, SEEN_MAX);
  assert.equal(r.seen.ids[0], '1001');
});

test('automations: an old alert, PR or issue that comes into the rows read is not new (T-0609)', () => {
  for (const w of [{ kind: 'securityAlert', repo: 'demo' }, { kind: 'prOpened', repo: 'demo' }, { kind: 'issueLabel', repo: 'demo', label: 'bug' }] as EventWatch[]) {
    // 35 open, 30 read. 20 is closed, so 5 comes in; then 36 opens, and it and 30 to 35 close, so 1 to 4 come in too.
    assert.deepEqual(looks(w, [down(35, 1), down(35, 1, 20), down(36, 1, 20), down(29, 1, 20)]), [[], [], ['36'], []], w.kind);
  }
});

test('automations: once GitHub lists all there is, an old number that comes in is new (T-0609)', () => {
  const w: EventWatch = { kind: 'issueLabel', repo: 'demo', label: 'bug' };
  // Issue 3 gets the label while 4 to 9 have it: a short list hid nothing.
  assert.deepEqual(looks(w, [down(9, 4), down(9, 3)]), [[], ['3']]);
  assert.deepEqual(looks(w, [down(40, 5), down(20, 5), down(20, 3, 4)]), [[], [], ['3']]);
});

test('automations: what GitHub still lists is not forgotten, however much came after it (T-0609)', () => {
  const w: EventWatch = { kind: 'prOpened', repo: 'demo' };
  const [one] = down(1, 1);
  const newer = Array.from({ length: SEEN_MAX + 60 }, (_, i) => [...down(i + 2, i + 2), one]);
  assert.deepEqual(looks(w, [[one], ...newer]).flat(), newer.map((r) => String(r[0].number)));
});

test('automations: a PR forgotten below the rows read stays old when it comes back in (T-0609)', () => {
  const w: EventWatch = { kind: 'prOpened', repo: 'demo' };
  const many = Array.from({ length: 10 }, (_, i) => down(30 + 30 * i, 1));
  const fired = looks(w, [...many, down(20, 1)]);
  assert.equal(fired.flat().length, 270);
  assert.deepEqual(fired.at(-1), []);
});

test('automations: a conflict GitHub had not worked out at the first look is not new, one that comes later is (T-0609)', () => {
  const w: EventWatch = { kind: 'mergeConflict', repo: 'demo' };
  const pr = (mergeable: string, head = 'abcdef123456') => [{ number: 4, mergeable, headRefOid: head, url: 'u4', title: 'Old', baseRefName: 'main' }];
  assert.deepEqual(looks(w, [pr('UNKNOWN'), pr('UNKNOWN'), pr('CONFLICTING'), pr('CONFLICTING')]), [[], [], [], []]);
  assert.deepEqual(looks(w, [pr('UNKNOWN'), pr('MERGEABLE'), pr('UNKNOWN'), pr('CONFLICTING')]), [[], [], [], ['4@abcdef123456']], 'its base moved');
  assert.deepEqual(looks(w, [pr('CONFLICTING'), pr('UNKNOWN'), pr('CONFLICTING'), pr('CONFLICTING', 'fedcba654321')]), [[], [], [], ['4@fedcba654321']]);
});

test('automations: a CI run under way that fails after a newer one is new (T-0609)', () => {
  const run = (databaseId: number, conclusion: string) => ({ databaseId, conclusion, headBranch: 'main' });
  const older = Array.from({ length: 18 }, (_, i) => run(50 - i, 'success'));
  assert.deepEqual(looks({ kind: 'ciFailed', repo: 'demo' }, [[run(61, 'failure'), run(60, ''), ...older], [run(61, 'failure'), run(60, 'failure'), ...older]]), [[], ['60']]);
});

test('automations: a PR of the app\'s own is not new once its task is gone (T-0609)', () => {
  let mine = true;
  const isOwn = (pr: { url: string }) => mine && pr.url === 'u9';
  const w: EventWatch = { kind: 'prOpened', repo: 'demo' };
  const before = freshEvents({ ids: [], floor: 0 }, parseEvents(w, JSON.stringify(down(9, 9)), isOwn));
  mine = false;
  assert.deepEqual([before.fresh, looks(w, [down(10, 9)], before.seen, isOwn)], [[], [['10']]]);
});

test('automations: what an older version saw goes on, and nothing old fires after the update (T-0609)', () => {
  const w: EventWatch = { kind: 'securityAlert', repo: 'demo' };
  const ids = down(35, 6).map((r) => String(r.number));
  // 36 opened and 20 was closed while the app was updated.
  assert.deepEqual(looks(w, [down(36, 1, 20, 21), down(36, 1, 19, 20, 21)], { ids }), [['36'], []]);
  assert.deepEqual(looks({ kind: 'prOpened', repo: 'demo' }, [down(35, 1, 20)], { ids: ids.slice(20) }, (pr) => Number(pr.url.slice(1)) > 15), [[]], 'few seen: the others are own PRs');
  assert.deepEqual(looks(w, [down(3, 1)], { ids: [...ids, '3', '2'] }), [['1']], 'a short list hid nothing');
  assert.deepEqual(looks(w, [down(1, 1)], { ids: [] }), [['1']]);
});

test('failed CI runs are read from gh, the rest left out', () => {
  const text = JSON.stringify([
    { databaseId: 7, conclusion: 'failure', headBranch: 'main', displayTitle: 'Add tax', url: 'u7' },
    { databaseId: 8, conclusion: 'success', headBranch: 'main' }, { databaseId: 9, conclusion: '', headBranch: 'main' },
  ]);
  assert.deepEqual(read({ kind: 'ciFailed', repo: 'demo' }, text), [{ kind: 'ciFailed', repo: 'demo', id: '7', branch: 'main', title: 'Add tax', url: 'u7' }]);
  assert.deepEqual(read({ kind: 'ciFailed', repo: 'demo' }, 'not json'), []);
});

test('opened PRs leave out the ones the app opened, and issues carry their labels', () => {
  const prs = JSON.stringify([{ number: 4, title: 'Mine', url: 'u4', baseRefName: 'main' }, { number: 5, title: 'Theirs', url: 'u5', baseRefName: 'main' }]);
  assert.deepEqual(read({ kind: 'prOpened', repo: 'demo' }, prs, own('u4')).map((e) => e.id), ['5']);
  assert.deepEqual(read({ kind: 'reviewRequested', repo: 'demo' }, prs, own('u4')).map((e) => e.id), ['4', '5']);
  const issues = JSON.stringify([{ number: 12, title: 'Tax', url: 'u12', labels: [{ name: 'bug' }, { name: 'ui' }] }]);
  assert.deepEqual(read({ kind: 'issueLabel', repo: 'demo', label: 'bug' }, issues)[0].labels, ['bug', 'ui']);
});

test('automations: a PR is the app\'s own by its URL, or by its branch until the task has the URL (T-0609)', () => {
  const repo = { name: 'demo', url: 'https://github.com/o/demo', defaultBranch: 'main' } as Repo;
  const task = (over: Partial<Task>) => ({ kind: 'code', repo: 'demo', branch: 'agent/t-7', status: 'running', prUrl: null, ...over }) as Task;
  const pr = (n: number, headRefName: string, isCrossRepository = false) => ({ number: n, title: `PR ${n}`, url: `https://github.com/o/demo/pull/${n}`, baseRefName: 'main', headRefName, isCrossRepository, mergeable: 'CONFLICTING', headRefOid: 'abcdef1234567890' });
  const text = JSON.stringify([pr(9, 'agent/t-7'), pr(8, 'agent/t-7', true), pr(7, 'fix-typo')]);
  const opened = (tasks: Task[], kind: 'prOpened' | 'mergeConflict' = 'prOpened') => read({ kind, repo: 'demo' }, text, appsPr(tasks, repo)).map((e) => e.url!.split('/').at(-1));
  assert.deepEqual(opened([task({})]), ['8', '7'], 'the Worker opened 9 and its turn goes on; 8 is a fork\'s');
  assert.deepEqual(opened([task({})], 'mergeConflict'), ['8', '7']);
  assert.deepEqual(opened([task({ status: 'done', prUrl: pr(9, '').url })]), ['8', '7']);
  assert.deepEqual(opened([task({ repo: 'web' })]), ['9', '8', '7'], 'the same branch name in another repository');
  for (const status of ['done', 'failed', 'cancelled'] as const) assert.deepEqual(opened([task({ status })]), ['9', '8', '7'], `${status} with no PR: the user opened it`);
  for (const kind of ['prOpened', 'mergeConflict'] as const) assert.match(watchArgs({ kind, repo: 'demo' }, 'github.com', 'o/demo').join(' '), /headRefName,isCrossRepository/);
});

test('each watch reads GitHub with its own gh command', () => {
  const args = (w: Parameters<typeof watchArgs>[0]) => watchArgs(w, 'github.com', 'o/demo');
  assert.deepEqual(args({ kind: 'ciFailed', repo: 'demo' }).slice(0, 2), ['run', 'list']);
  assert.deepEqual(args({ kind: 'ciFailed', repo: 'demo' }).slice(-2), ['-R', 'github.com/o/demo']);
  assert.ok(args({ kind: 'reviewRequested', repo: 'demo' }).includes('review-requested:@me'));
  assert.ok(!args({ kind: 'prOpened', repo: 'demo' }).includes('--search'));
  const issue = args({ kind: 'issueLabel', repo: 'demo', label: 'bug' });
  assert.equal(issue[issue.indexOf('--label') + 1], 'bug');
});

test('automations: the T-0341 events read comments, conflicts and alerts through the API on the repository\'s host', () => {
  const comments = watchArgs({ kind: 'prComment', repo: 'demo' }, 'ghe.example.com', 'o/demo');
  assert.deepEqual(comments.slice(0, 2), ['api', 'repos/o/demo/issues/comments?sort=created&direction=desc&per_page=30']);
  assert.deepEqual(comments.slice(-2), ['--hostname', 'ghe.example.com']);
  assert.match(watchArgs({ kind: 'securityAlert', repo: 'demo' }, 'github.com', 'o/demo')[1], /^repos\/o\/demo\/dependabot\/alerts\?state=open/);
  const conflict = watchArgs({ kind: 'mergeConflict', repo: 'demo' }, 'github.com', 'o/demo');
  assert.match(conflict[conflict.indexOf('--json') + 1], /mergeable/);
  assert.deepEqual([needsLogin({ kind: 'prComment', repo: 'demo' }), needsLogin({ kind: 'mergeConflict', repo: 'demo' })], [true, false]);
});

test('automations: PR comments leave out the user\'s own, bots\', issues\' and those on the app\'s own PRs', () => {
  const c = (id: number, url: string, login: string, type = 'User', body = 'Please rename this\nand more') => ({ id, html_url: url, body, user: { login, type } });
  const text = JSON.stringify([
    c(1, 'https://github.com/o/demo/pull/4#issuecomment-1', 'amy'),
    c(2, 'https://github.com/o/demo/pull/4#issuecomment-2', 'me'),
    c(3, 'https://github.com/o/demo/pull/4#issuecomment-3', 'ci-bot', 'Bot'),
    c(4, 'https://github.com/o/demo/issues/9#issuecomment-4', 'amy'),
    c(5, 'https://github.com/o/demo/pull/7#issuecomment-5', 'amy'),
  ]);
  const evs = read({ kind: 'prComment', repo: 'demo' }, text, own('https://github.com/o/demo/pull/7'), 'me');
  assert.deepEqual(evs, [{ kind: 'prComment', repo: 'demo', id: '1', title: 'Please rename this', url: 'https://github.com/o/demo/pull/4#issuecomment-1', author: 'amy' }]);
  assert.match(eventContext(evs[0]), /^New PR comment https:\/\/github\.com\/o\/demo\/pull\/4#issuecomment-1 by @amy \("Please rename this"\)/);
});

test('automations: a PR in conflict is an event once per head, the app\'s own PRs left out; alerts carry severity and package', () => {
  const pr = (n: number, mergeable: string, head = 'abcdef1234567890') => ({ number: n, title: `PR ${n}`, url: `u${n}`, baseRefName: 'main', mergeable, headRefOid: head });
  const text = JSON.stringify([pr(4, 'CONFLICTING'), pr(5, 'MERGEABLE'), pr(6, 'UNKNOWN'), pr(7, 'CONFLICTING')]);
  const evs = read({ kind: 'mergeConflict', repo: 'demo' }, text, own('u7'));
  assert.deepEqual(evs.map((e) => [e.id, e.branch]), [['4@abcdef123456', 'main']]);
  assert.notEqual(read({ kind: 'mergeConflict', repo: 'demo' }, JSON.stringify([pr(4, 'CONFLICTING', '0123456789abcdef')]))[0].id, evs[0].id);
  assert.ok(matchesEvent({ kind: 'mergeConflict', repo: 'demo', branch: 'main' }, evs[0]));
  assert.ok(!matchesEvent({ kind: 'mergeConflict', repo: 'demo', branch: 'dev' }, evs[0]));
  const alerts = JSON.stringify([
    { number: 3, state: 'open', html_url: 'a3', security_advisory: { summary: 'Prototype pollution' }, security_vulnerability: { severity: 'high' }, dependency: { package: { name: 'lodash' } } },
    { number: 2, state: 'dismissed', html_url: 'a2' },
  ]);
  const a = read({ kind: 'securityAlert', repo: 'demo' }, alerts);
  assert.deepEqual(a.map((e) => [e.id, e.title]), [['3', 'high · lodash: Prototype pollution']]);
  assert.match(eventContext(a[0]), /^Security alert a3 \("high · lodash: Prototype pollution"\) was opened \(repository demo\)/);
});

test('automations: the new events normalize to a repository, and only a conflict takes a branch', () => {
  assert.deepEqual(normalizeTrigger({ kind: 'prComment', repo: ' demo ', branch: 'main' }), { kind: 'prComment', repo: 'demo' });
  assert.deepEqual(normalizeTrigger({ kind: 'securityAlert' }), { kind: 'securityAlert', repo: undefined });
  assert.deepEqual(normalizeTrigger({ kind: 'mergeConflict', repo: 'demo', branch: 'main' }), { kind: 'mergeConflict', repo: 'demo', branch: 'main' });
  assert.deepEqual(eventWatches([{ enabled: true, trigger: { kind: 'securityAlert', repo: 'demo' } }], ['demo']), [{ kind: 'securityAlert', repo: 'demo' }]);
});

test('an edited automation keeps or changes its limit', () => {
  const a: Automation = { id: 'a', title: 'x', prompt: 'x', trigger: { kind: 'ciFailed' }, enabled: true, lastRunAt: null, nextRunAt: null, createdAt: '', maxPerDay: 3 };
  assert.equal(editedAutomation(a, 'x', { kind: 'ciFailed' }, new Date()).maxPerDay, 3);
  assert.equal(editedAutomation(a, 'x', { kind: 'ciFailed' }, new Date(), null).maxPerDay, null);
});

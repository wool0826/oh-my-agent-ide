import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BOT_TEMPLATES, NEW_BOT_WAYS, TEMPLATE_IDS, TEMPLATE_TILES, archivedBotMemoryFile, botAutoTitle, botCounts, botHolds, botHome, botRunFor, botRunHeld, botMemoryFile, botNameError, botNote,
  BOT_PERMISSIONS, PRECHECK_MAX, botNotifies, botRecent, botState, botTaskModel, cleanBotModel, cleanBotName, cleanPrecheck, precheckShell, precheckSkip, defaultTrigger, findBot, foldSections, freeBotName, runNowPlan, taskBot, triggerRunPlan, templateTriggers, trigNext,
} from '../src/shared/bots';
import { normalizeTrigger } from '../src/shared/automations';
import type { Automation, Bot, Decision, Task } from '../src/shared/types';

function task(id: string, patch: Partial<Task> = {}): Task {
  return {
    id, title: `title ${id}`, prompt: '', kind: 'code', repo: 'demo', workerId: 'W-01', status: 'running',
    branch: null, prUrl: null, prState: null, summary: null, files: [],
    createdAt: '', updatedAt: '', finishedAt: null, reviewSyncedAt: null, seenCommentIds: [], afterTaskId: null, botId: 'b1',
    ...patch,
  };
}

function bot(patch: Partial<Bot> = {}): Bot {
  return { id: 'b1', name: 'ci-watch', repo: 'demo', job: 'Watch CI.', permission: 'auto', telegram: true, paused: false, template: 'ciWatch', createdAt: '', ...patch };
}

function auto(id: string, patch: Partial<Automation> = {}): Automation {
  return { id, title: id, prompt: 'p', trigger: { kind: 'daily', time: '09:00', weekdays: false }, enabled: true, lastRunAt: null, nextRunAt: null, createdAt: '', botId: 'b1', ...patch };
}

function decision(id: string, taskId: string, patch: Partial<Decision> = {}): Decision {
  return { id, source: 'permission', workerId: 'W-01', taskId, title: 'npm i', detail: '', code: null, options: [], questionKey: null, status: 'pending', answer: null, createdAt: '', answeredAt: null, ...patch };
}

test('bots: a name is cleaned to lower-case words joined by "-"', () => {
  assert.equal(cleanBotName('  CI  Watch_bot '), 'ci-watch-bot');
  assert.equal(cleanBotName('--release--'), 'release');
});

test('bots: a name must be filled, short, of a–z, 0–9 and "-", and not another bot\'s', () => {
  const others = [bot()];
  assert.equal(botNameError('', others), 'empty');
  assert.equal(botNameError('a'.repeat(33), others), 'long');
  assert.equal(botNameError('리뷰', others), 'chars');
  assert.equal(botNameError('ci.watch', others), 'chars');
  assert.equal(botNameError('ci-watch', others), 'taken');
  assert.equal(botNameError('ci-watch', others, 'b1'), null);
  assert.equal(botNameError('triage', others), null);
});

test('bots: a template\'s name gets the next free number while another bot has it', () => {
  assert.equal(freeBotName('release', []), 'release');
  assert.equal(freeBotName('release', [bot({ name: 'release' }), bot({ name: 'release-2' })]), 'release-3');
});

test('bots: the memory file is bots/<name>.md', () => {
  assert.equal(botMemoryFile('ci-watch'), 'bots/ci-watch.md');
});

test('bots: every template has a job, a valid name and triggers that normalize', () => {
  for (const id of TEMPLATE_IDS) {
    if (id === 'custom') { assert.deepEqual(templateTriggers(id, 'demo'), []); continue; }
    const tpl = BOT_TEMPLATES[id];
    assert.ok(tpl.job.length > 20, id);
    assert.equal(botNameError(tpl.name, []), null, id);
    assert.ok(tpl.triggers.length > 0, id);
    for (const t of templateTriggers(id, 'demo')) assert.ok(!('error' in normalizeTrigger(t.trigger)), `${id} ${t.trigger.kind}`);
  }
});

test('bots: a template\'s event triggers watch the bot\'s repository; its schedules stay as they are', () => {
  const ts = templateTriggers('issueTriage', 'demo').map((x) => x.trigger);
  assert.deepEqual(ts, [{ kind: 'issueLabel', label: 'bug', repo: 'demo' }, { kind: 'daily', time: '09:00', weekdays: true }]);
  assert.equal(templateTriggers('ciWatch', 'demo')[0].maxPerDay, 3);
  assert.equal(templateTriggers('release', 'demo')[0].maxPerDay, null);
});

test('bots: a trigger added by hand has its usual settings on the bot\'s repository', () => {
  assert.deepEqual(defaultTrigger('weekdays', 'demo').trigger, { kind: 'daily', time: '09:00', weekdays: true });
  assert.deepEqual(defaultTrigger('prOpened', 'demo').trigger, { kind: 'prOpened', repo: 'demo' });
  assert.equal(defaultTrigger('prOpened', 'demo').maxPerDay, 3);
});

test('bots: an automation is listed under its bot\'s name', () => {
  assert.equal(botAutoTitle('ci-watch', 'A CI run failed.\nMore'), 'ci-watch: A CI run failed.');
  assert.equal(botAutoTitle('x', 'y'.repeat(80)).length, 48);
});

test('bots: a paused or removed bot holds its automations; one of no bot is never held', () => {
  assert.equal(botHolds({ botId: 'b1' }, [bot()]), false);
  assert.equal(botHolds({ botId: 'b1' }, [bot({ paused: true })]), true);
  assert.equal(botHolds({ botId: 'gone' }, [bot()]), true);
  assert.equal(botHolds({}, []), false);
});

test('bots: a waiting question to a paused bot still runs; a fired run of it, or anything of a removed bot, is dropped (T-0347)', () => {
  assert.equal(botRunHeld('b1', true, [bot({ paused: true })]), false);
  assert.equal(botRunHeld('b1', false, [bot({ paused: true })]), true);
  assert.equal(botRunHeld('gone', true, [bot()]), true);
  assert.equal(botRunHeld('b1', false, [bot()]), false);
});

test('bots: a bot named from the command line or the phone runs unless it is unknown, paused, or off for the phone (T-0347)', () => {
  const b = bot({ telegram: false });
  assert.deepEqual(botRunFor(' CI Watch ', [b], false), { bot: b });
  assert.deepEqual(botRunFor('b1', [b], false), { bot: b });
  assert.deepEqual(botRunFor(' nope ', [b], false), { error: 'noBot', name: 'nope' });
  assert.deepEqual(botRunFor('ci-watch', [b], true), { error: 'phoneOff', name: 'ci-watch' });
  assert.deepEqual(botRunFor('ci-watch', [bot({ paused: true })], false), { error: 'paused', name: 'ci-watch' });
});

test('bots: a run\'s result goes to the phone as the bot is set', () => {
  assert.equal(botNotifies(undefined, []), true);
  assert.equal(botNotifies('b1', [bot()]), true);
  assert.equal(botNotifies('b1', [bot({ telegram: false })]), false);
  assert.equal(botNotifies('gone', [bot()]), false);
});

test('bots: a bot is found by its id or its name as cleaned', () => {
  const bots = [bot(), bot({ id: 'b2', name: 'release' })];
  assert.equal(findBot('b1', bots)?.id, 'b1');
  assert.equal(findBot(' Release ', bots)?.id, 'b2');
  assert.equal(findBot('nobody', bots), null);
  assert.equal(findBot(undefined, bots), null);
});

test('bots: a task made outside a bot\'s turn is no bot\'s, even when the model names one', () => {
  const bots = [bot(), bot({ id: 'b2', name: 'release' })];
  assert.deepEqual(taskBot('release', [], bots), { bot: null });
  assert.deepEqual(taskBot(undefined, [], bots), { bot: null });
  assert.deepEqual(taskBot(undefined, ['gone'], bots), { bot: null });
});

test('bots: a task made in a bot\'s turn is that bot\'s when the model leaves bot out or names another', () => {
  const bots = [bot(), bot({ id: 'b2', name: 'release' })];
  assert.deepEqual(taskBot(undefined, ['b1'], bots), { bot: 'b1' });
  assert.deepEqual(taskBot(undefined, ['b1', 'b1'], bots), { bot: 'b1' });
  assert.deepEqual(taskBot('ci-watch', ['b1'], bots), { bot: 'b1' });
  assert.deepEqual(taskBot('release', ['b1'], bots), { bot: 'b1' });
});

test('bots: a turn with several bots makes create_task name one of them', () => {
  const bots = [bot(), bot({ id: 'b2', name: 'release' })];
  assert.deepEqual(taskBot('release', ['b1', 'b2'], bots), { bot: 'b2' });
  const r = taskBot(undefined, ['b1', 'b2'], bots);
  assert.ok('error' in r && /ci-watch, release/.test(r.error) && /Pass bot/.test(r.error));
});

test('bots: "Run now" runs the first schedule with its own prompt', () => {
  const autos = [
    auto('e', { trigger: { kind: 'prOpened', repo: 'demo' }, prompt: 'A PR was opened. Review it.' }),
    auto('s', { prompt: 'Do your daily round.' }),
    auto('x', { botId: 'other' }),
  ];
  assert.deepEqual(runNowPlan(bot(), autos), { auto: autos[1], prompt: 'Do your daily round.' });
});

test('bots: "Run now" with only event triggers asks to go over what is open now, not about an event', () => {
  const autos = [
    auto('pr', { trigger: { kind: 'prOpened', repo: 'demo' } }),
    auto('rr', { trigger: { kind: 'reviewRequested', repo: 'demo' } }),
    auto('ci', { trigger: { kind: 'ciFailed', repo: 'demo' } }),
  ];
  const plan = runNowPlan(bot(), autos);
  assert.equal(plan?.auto.id, 'pr');
  assert.equal(plan?.prompt, 'Go over the open PRs and recent CI runs on demo that need your job now.');
  assert.equal(runNowPlan(bot(), [auto('i', { trigger: { kind: 'issueLabel', label: 'bug', repo: 'demo' } })])?.prompt, 'Go over the open issues on demo that need your job now.');
  assert.equal(runNowPlan(bot(), [auto('x', { botId: 'other' })]), null);
});

test("bots: one trigger run now keeps a schedule's prompt, asks an event to go over what is open, and refuses another bot's", () => {
  const autos = [auto('s', { prompt: 'Do your daily round.' }), auto('ci', { trigger: { kind: 'ciFailed', repo: 'demo' }, prompt: 'CI failed. Fix it.' }), auto('x', { botId: 'other' })];
  assert.deepEqual(triggerRunPlan(bot(), autos, 's'), { auto: autos[0], prompt: 'Do your daily round.' });
  assert.deepEqual(triggerRunPlan(bot(), autos, 'ci'), { auto: autos[1], prompt: 'Go over the recent CI runs on demo that need your job now.' });
  assert.equal(triggerRunPlan(bot(), autos, 'x'), null);
  assert.equal(triggerRunPlan(bot(), autos, 'gone'), null);
});

test('bots: a removed bot\'s memory file is kept under a dated name no bot can have', () => {
  assert.equal(archivedBotMemoryFile('ci-watch', '2026-12-09'), 'bots/ci-watch.2026-12-09.md');
  const taken = new Set(['bots/ci-watch.2026-12-09.md', 'bots/ci-watch.2026-12-09-2.md']);
  assert.equal(archivedBotMemoryFile('ci-watch', '2026-12-09', (r) => taken.has(r)), 'bots/ci-watch.2026-12-09-3.md');
  assert.notEqual(botNameError('ci-watch.2026-12-09', []), null);
});

test('bots: every template hands what needs gh to a Worker; pr-review changes no code', () => {
  for (const id of ['ciWatch', 'prReview', 'issueTriage'] as const) {
    assert.match(BOT_TEMPLATES[id].job, /to a Worker as a task of kind other on this repository/, id);
  }
  assert.match(BOT_TEMPLATES.prReview.job, /Change no code/);
  assert.match(BOT_TEMPLATES.release.job, /to a Worker as one code task/);
});

test('bots: the note before a question asked from its home answers as the bot, with its job and memory (T-0347)', () => {
  const n = botNote(bot(), '- main is flaky\n', '', true);
  assert.match(n, /^\[Bot: ci-watch\] The user asks the bot "ci-watch"/);
  assert.match(n, /hand work to a Worker only when the message asks for it/);
  assert.doesNotMatch(n, /Do its job below/);
  assert.match(n, /Job:\nWatch CI\./);
  assert.match(n, /Memory \(bots\/ci-watch\.md\):\n- main is flaky$/);
});

test('bots: the note before a run says who, the job, how tasks run and the memory', () => {
  const n = botNote(bot({ permission: 'plan' }), '- main is flaky on Windows\n', 'https://github.com/me/demo');
  assert.match(n, /^\[Bot: ci-watch\]/);
  assert.match(n, /repo "demo" and bot "ci-watch"/);
  assert.match(n, /You have no shell/);
  assert.match(n, /kind "other" when no code changes/);
  assert.match(n, /--repo https:\/\/github\.com\/me\/demo/);
  assert.doesNotMatch(botNote(bot(), ''), /--repo/);
  assert.match(n, /plan first/);
  assert.match(n, /Job:\nWatch CI\./);
  assert.match(n, /Memory \(bots\/ci-watch\.md\):\n- main is flaky on Windows$/);
  assert.match(botNote(bot(), ''), /Memory \(bots\/ci-watch\.md\):\n\(empty\)$/);
  assert.doesNotMatch(botNote(bot(), ''), /plan first/);
});

test('bots: a pending card or a task waiting for the user needs the user; the rest go by status', () => {
  const tasks = [
    task('T-1', { status: 'running' }),
    task('T-2', { status: 'waiting' }),
    task('T-3', { status: 'waiting', waitingOn: 'dispatcher' }),
    task('T-4', { status: 'queued' }),
    task('T-5', { status: 'blocked' }),
    task('T-6', { status: 'pr_open', prState: 'OPEN' }),
    task('T-7', { status: 'done' }),
    task('T-8', { status: 'running', botId: 'other' }),
    task('T-9', { status: 'running' }),
  ];
  const decs = [decision('D-1', 'T-9'), decision('D-2', 'T-8'), decision('D-3', 'T-1', { status: 'answered' })];
  const h = botHome(bot(), tasks, decs, [], new Date());
  assert.deepEqual(h.needs.map((r) => [r.task.id, r.decision?.id ?? null]), [['T-9', 'D-1'], ['T-2', null]]);
  assert.deepEqual(h.progress.map((x) => x.id), ['T-1', 'T-3']);
  assert.deepEqual(h.waiting.map((x) => x.id), ['T-4', 'T-5', 'T-6']);
});

test('bots: planned lists the schedules that are on, soonest first, and nothing while paused', () => {
  const now = new Date(2026, 11, 9, 10, 0);
  const autos = [
    auto('a1', { nextRunAt: new Date(2026, 11, 11, 9).toISOString() }),
    auto('a2', { nextRunAt: new Date(2026, 11, 10, 9).toISOString() }),
    auto('a3', { enabled: false, nextRunAt: new Date(2026, 11, 10, 8).toISOString() }),
    auto('a4', { trigger: { kind: 'ciFailed', repo: 'demo' } }),
    auto('a5', { trigger: { kind: 'every', hours: 2 } }),
    auto('a6', { botId: 'other', nextRunAt: new Date(2026, 11, 9, 11).toISOString() }),
  ];
  const h = botHome(bot(), [], [], autos, now);
  assert.deepEqual(h.planned.map((r) => r.auto.id), ['a5', 'a2', 'a1']);
  assert.equal(h.planned[0].at, new Date(2026, 11, 9, 12).toISOString());
  assert.deepEqual(botHome(bot({ paused: true }), [], [], autos, now).planned, []);
});

test('bots: the dot shows paused, then needs, working, waiting, idle', () => {
  const t = task('T-1');
  assert.equal(botState(bot({ paused: true }), { needs: [{ task: t, decision: null }], progress: [], waiting: [] }), 'paused');
  assert.equal(botState(bot(), { needs: [{ task: t, decision: null }], progress: [t], waiting: [] }), 'needs');
  assert.equal(botState(bot(), { needs: [], progress: [t], waiting: [t] }), 'working');
  assert.equal(botState(bot(), { needs: [], progress: [], waiting: [t] }), 'waiting');
  assert.equal(botState(bot(), { needs: [], progress: [], waiting: [] }), 'idle');
});

test("bots: Recent lists the bot's ended tasks newest first, merged ones by their merge, at most three", () => {
  const tasks = [
    task('T-1', { status: 'done', finishedAt: '2026-12-01T10:00:00Z' }),
    task('T-2', { status: 'done', prState: 'MERGED', finishedAt: '2026-12-01T09:00:00Z', mergedAt: '2026-12-03T09:00:00Z' }),
    task('T-3', { status: 'failed', finishedAt: '2026-12-02T09:00:00Z' }),
    task('T-4', { status: 'failed', stopped: true, finishedAt: '2026-12-04T09:00:00Z' }),
    task('T-5', { status: 'cancelled', finishedAt: '2026-12-04T09:00:00Z' }),
    task('T-6', { status: 'running' }),
    task('T-7', { status: 'done', botId: null, finishedAt: '2026-12-05T09:00:00Z' }),
    task('T-8', { status: 'done', finishedAt: null, updatedAt: '2026-11-30T09:00:00Z' }),
  ];
  assert.deepEqual(botRecent(bot(), tasks).map((r) => [r.task.id, r.how, r.at]), [
    ['T-2', 'merged', '2026-12-03T09:00:00Z'], ['T-3', 'failed', '2026-12-02T09:00:00Z'], ['T-1', 'done', '2026-12-01T10:00:00Z'],
  ]);
  assert.deepEqual(botRecent(bot(), tasks, 10).map((r) => r.task.id), ['T-2', 'T-3', 'T-1', 'T-8']);
  assert.deepEqual(botRecent(bot(), []), []);
});

test('bots: empty sections fold apart from the others, each keeping its order', () => {
  const secs = [{ id: 'a', n: 0 }, { id: 'b', n: 2 }, { id: 'c', n: 0 }, { id: 'd', n: 1 }];
  assert.deepEqual(foldSections(secs), { zero: [secs[0], secs[2]], full: [secs[1], secs[3]] });
  assert.deepEqual(foldSections([]), { zero: [], full: [] });
});

test('bots: the footer counts done, failed and all of the bot\'s tasks', () => {
  const tasks = [
    task('T-1', { status: 'done' }), task('T-2', { status: 'pr_open', prState: 'MERGED' }), task('T-3', { status: 'failed' }),
    task('T-4', { status: 'failed', stopped: true }), task('T-5', { status: 'running' }), task('T-6', { status: 'done', botId: null }),
  ];
  assert.deepEqual(botCounts(bot(), tasks), { done: 2, failed: 1, total: 5 });
});

test('bots: the five T-0341 templates come before Custom, each with its own trigger', () => {
  assert.deepEqual(TEMPLATE_IDS.slice(4), ['deps', 'security', 'docs', 'stalePrs', 'digest', 'custom']);
  assert.deepEqual(templateTriggers('security', 'demo').map((x) => x.trigger), [{ kind: 'securityAlert', repo: 'demo' }]);
  assert.deepEqual(templateTriggers('deps', 'demo').map((x) => x.trigger), [{ kind: 'weekly', day: 1, time: '09:00' }]);
  assert.deepEqual([BOT_TEMPLATES.deps.permission, BOT_TEMPLATES.docs.permission, BOT_TEMPLATES.stalePrs.permission, BOT_TEMPLATES.digest.permission], ['plan', 'plan', 'auto', 'auto']);
  for (const id of ['stalePrs', 'digest'] as const) assert.match(BOT_TEMPLATES[id].job, /Change no code/, id);
  assert.equal(new Set(TEMPLATE_IDS.filter((x) => x !== 'custom').map((x) => BOT_TEMPLATES[x as Exclude<typeof x, 'custom'>].name)).size, 9);
});

test('bots: a bot\'s tasks run on its model while the accounts offer it; a builder\'s do not', () => {
  const known = (id: string) => id !== 'gone-model';
  assert.equal(botTaskModel({ model: 'claude-sonnet-5-5' }, null, known), 'claude-sonnet-5-5');
  assert.equal(botTaskModel({ model: 'claude-sonnet-5-5' }, 'bot-builder', known), null);
  assert.equal(botTaskModel({ model: 'gone-model' }, null, known), null);
  assert.equal(botTaskModel({}, null, known), null);
  assert.equal(botTaskModel(undefined, null, known), null);
  assert.deepEqual([cleanBotModel(' claude-opus-5-5 '), cleanBotModel(''), cleanBotModel(null), cleanBotModel(3), cleanBotModel('x'.repeat(101))], ['claude-opus-5-5', null, null, null, null]);
});

test('bots: Run now on a bot with only the new events asks it to go over what they watch', () => {
  const auto = (id: string, kind: 'prComment' | 'securityAlert'): Automation => ({ id, title: id, prompt: 'p', trigger: { kind, repo: 'demo' }, enabled: true, lastRunAt: null, nextRunAt: null, createdAt: '', botId: 'b' });
  const plan = runNowPlan({ id: 'b', repo: 'demo' }, [auto('1', 'prComment'), auto('2', 'securityAlert')]);
  assert.equal(plan?.prompt, 'Go over the recent PR comments and open security alerts on demo that need your job now.');
});

test('bots: the dialog\'s tiles are the templates without Custom; Custom and Builder are ways of the New bot menu', () => {
  assert.deepEqual(TEMPLATE_TILES, TEMPLATE_IDS.filter((id) => id !== 'custom'));
  assert.ok(!(TEMPLATE_TILES as readonly string[]).includes('custom'));
  assert.deepEqual([...NEW_BOT_WAYS], ['template', 'custom', 'builder']);
});

test('bots: a trigger chip\'s menu says when a schedule switched on runs next, none while it is off or its bot is paused', () => {
  const at = '2026-12-11T09:00:00.000Z';
  assert.equal(trigNext({ enabled: true, nextRunAt: at }, { paused: false }), at);
  assert.equal(trigNext({ enabled: false, nextRunAt: at }, { paused: false }), null);
  assert.equal(trigNext({ enabled: true, nextRunAt: at }, { paused: true }), null);
  assert.equal(trigNext({ enabled: true, nextRunAt: null }, { paused: false }), null);
});

test('bots: a precheck is one trimmed line up to its limit, and none when empty', () => {
  assert.equal(cleanPrecheck('  gh run list --status failure\r\n --limit 1 '),'gh run list --status failure --limit 1');
  assert.equal(cleanPrecheck('   '), null);
  assert.equal(cleanPrecheck(undefined), null);
  assert.equal(cleanPrecheck('x'.repeat(PRECHECK_MAX + 10))!.length, PRECHECK_MAX);
});

test('bots: a precheck runs in the platform shell', () => {
  assert.deepEqual(precheckShell('exit 1', 'win32', undefined), { cmd: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-Command', 'exit 1'] });
  assert.deepEqual(precheckShell('exit 1', 'darwin', '/bin/zsh'), { cmd: '/bin/zsh', args: ['-lc', 'exit 1'] });
  assert.deepEqual(precheckShell('exit 1', 'linux', undefined), { cmd: '/bin/sh', args: ['-lc', 'exit 1'] });
});

test('bots: a precheck that exits 0 lets the run go on; any other end skips it with its exit and last lines', () => {
  const r = { exit: 0, timedOut: false, spawnError: null, stdout: 'ok', stderr: '' };
  assert.equal(precheckSkip(r), null);
  assert.deepEqual(precheckSkip({ ...r, exit: 1, stdout: 'a\n\nb\nc\n' }), { exit: 1, tail: 'b c' });
  assert.deepEqual(precheckSkip({ ...r, exit: 2, stderr: 'boom' }), { exit: 2, tail: 'boom' });
  assert.deepEqual(precheckSkip({ ...r, exit: null, timedOut: true }), { exit: null, tail: 'No end in 60 s.' });
  assert.deepEqual(precheckSkip({ ...r, exit: null, spawnError: 'spawn sh ENOENT' }), { exit: null, tail: 'spawn sh ENOENT' });
});

test('bots: a report-only bot is a permission of its own, and the Dispatcher hears its tasks only read', () => {
  assert.deepEqual(BOT_PERMISSIONS, ['auto', 'plan', 'report']);
  const note = botNote({ name: 'ci', repo: 'web', job: 'Watch CI.', permission: 'report' }, '');
  assert.match(note, /report only: its Workers read and report/);
  assert.doesNotMatch(botNote({ name: 'ci', repo: 'web', job: 'Watch CI.', permission: 'auto' }, ''), /report only/);
});

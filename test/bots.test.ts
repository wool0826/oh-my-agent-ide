import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BOT_TEMPLATES, TEMPLATE_IDS, botAutoTitle, botCounts, botHolds, botHome, botMemoryFile, botNameError, botNote, botNotifies,
  botState, cleanBotName, defaultTrigger, freeBotName, taskBot, templateTriggers,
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

test('bots: a run\'s result goes to the phone as the bot is set', () => {
  assert.equal(botNotifies(undefined, []), true);
  assert.equal(botNotifies('b1', [bot()]), true);
  assert.equal(botNotifies('b1', [bot({ telegram: false })]), false);
  assert.equal(botNotifies('gone', [bot()]), false);
});

test('bots: a task goes to the bot named in create_task, else to the only bot of the turn', () => {
  const bots = [bot(), bot({ id: 'b2', name: 'release' })];
  assert.equal(taskBot('release', ['b1'], bots), 'b2');
  assert.equal(taskBot('b1', [], bots), 'b1');
  assert.equal(taskBot(' Release ', [], bots), 'b2');
  assert.equal(taskBot(undefined, ['b1', 'b1'], bots), 'b1');
  assert.equal(taskBot(undefined, ['b1', 'b2'], bots), null);
  assert.equal(taskBot('nobody', [], bots), null);
  assert.equal(taskBot(undefined, ['gone'], bots), null);
});

test('bots: the note before a run says who, the job, how tasks run and the memory', () => {
  const n = botNote(bot({ permission: 'plan' }), '- main is flaky on Windows\n');
  assert.match(n, /^\[Bot: ci-watch\]/);
  assert.match(n, /repo "demo" and bot "ci-watch"/);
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

test('bots: the footer counts done, failed and all of the bot\'s tasks', () => {
  const tasks = [
    task('T-1', { status: 'done' }), task('T-2', { status: 'pr_open', prState: 'MERGED' }), task('T-3', { status: 'failed' }),
    task('T-4', { status: 'failed', stopped: true }), task('T-5', { status: 'running' }), task('T-6', { status: 'done', botId: null }),
  ];
  assert.deepEqual(botCounts(bot(), tasks), { done: 2, failed: 1, total: 5 });
});

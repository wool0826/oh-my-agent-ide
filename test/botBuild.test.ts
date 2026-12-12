import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILDER_RULES, builderAt, builderPrompt, builderTitle, diffCount, diffHunks, fileDiff, lastBuilder, proposalListener, proposalReply, proposalRows, proposeInput, shownValue,
  withBuilderRules, PROPOSAL_KEYS, SETTING_BOXES, TOOL_KEYS, isDefaultSetting, manifestValue, runRows, runValue, MCP_RUN_ROWS,
} from '../src/shared/botBuild';
import { checkManifest, type BotManifest } from '../src/shared/botWatch';
import { awayVerdict } from '../src/shared/awayMode';
import { remoteChoices, answersByReply } from '../src/shared/remoteDecision';
import { notifyActions } from '../src/shared/notifyActions';
import { decisionKeys, decisionKind, keyAnswer } from '../src/shared/decisionView';
import { worthRemembering } from '../src/shared/decisionMemory';
import { tr, type Key } from '../src/shared/i18n';
import { ALLOW, DENY, type Bot, type Task } from '../src/shared/types';

const manifest = (raw: Record<string, unknown>): BotManifest => {
  const r = checkManifest({ script: 'collect.js', every: 15, ...raw });
  if ('error' in r) throw new Error(r.error);
  return r.manifest;
};
const say = (key: Key, vars?: Record<string, string | number>) => tr('en', key, vars);

test('botBuild: a new bot lists every setting once with no change marked', () => {
  const rows = proposalRows(null, manifest({ secrets: ['API_TOKEN'] }));
  // A script bot's card has no MCP rows: neither side of it uses them.
  assert.deepEqual(rows.map((r) => r.key), PROPOSAL_KEYS.filter((k) => k !== 'mcp' && k !== 'mcpServers'));
  assert.ok(rows.every((r) => r.before === null && !r.changed));
  assert.equal(rows.find((r) => r.key === 'secrets')!.after, 'API_TOKEN');
});

test('botBuild: a new version marks only the settings it changes', () => {
  const rows = proposalRows(manifest({}), manifest({ every: 30, ignore: ['at'], model: 'claude-sonnet-5-5' }));
  assert.deepEqual(rows.filter((r) => r.changed).map((r) => r.key), ['every', 'ignore', 'model']);
  const every = rows.find((r) => r.key === 'every')!;
  assert.deepEqual([every.before, every.after], ['15', '30']);
  assert.equal(rows.find((r) => r.key === 'model')!.after, 'claude-sonnet-5-5');
  assert.equal(rows.find((r) => r.key === 'analyst')!.after, 'worker');
});

test('botBuild: a setting shows in words and units, none as a dash', () => {
  assert.equal(shownValue(say, 'every', '15'), '15 min');
  assert.equal(shownValue(say, 'timeoutSec', '60'), '60s');
  assert.equal(shownValue(say, 'maxOutputKb', '256'), '256 KB');
  assert.equal(shownValue(say, 'analyzeWhen', 'changed'), 'On change');
  assert.equal(shownValue(say, 'github', 'off'), 'Off');
  assert.equal(shownValue(say, 'analyst', 'dispatcher'), 'Dispatcher');
  assert.equal(shownValue(say, 'ignore', ''), '—');
  assert.equal(shownValue(say, 'every', null), '—');
  assert.equal(shownValue(say, 'model', 'claude-sonnet-5-5'), 'Sonnet 5.5');
  assert.equal(shownValue(say, 'model', ''), 'Default');
  assert.equal(shownValue(say, 'model', null), '—');
});

test('botBuild: the programs a package requires and its env values are rows to approve, a changed value marked', () => {
  const before = manifest({ requires: ['gh'], env: { SENTRY_ORG: 'acme' } });
  const rows = proposalRows(before, manifest({ requires: ['gh', 'sentry-cli'], env: { SENTRY_ORG: 'other' } }));
  const row = (k: string) => rows.find((r) => r.key === k)!;
  assert.deepEqual([row('requires').before, row('requires').after, row('requires').changed], ['gh', 'gh, sentry-cli', true]);
  assert.deepEqual([row('env').before, row('env').after, row('env').changed], ['SENTRY_ORG=acme', 'SENTRY_ORG=other', true]);
  assert.deepEqual(PROPOSAL_KEYS.slice(4, 6), ['requires', 'env']);
  assert.ok(BUILDER_RULES.some((r) => r.includes('requires') && r.includes('env')));
});

test('botBuild: a file diff keeps the common lines in order and marks the rest', () => {
  const d = fileDiff('a\nb\nc\nd', 'a\nc\nx\nd');
  assert.deepEqual(d.map((l) => `${l.k}${l.t}`), [' a', '-b', ' c', '+x', ' d']);
  assert.deepEqual(diffCount(d), { add: 1, del: 1 });
  assert.deepEqual(fileDiff(null, 'a\nb').map((l) => l.k), ['+', '+']);
  // A final newline is not a line of its own, and CRLF reads as LF.
  assert.deepEqual(fileDiff('a\r\nb\r\n', 'a\nb\n').map((l) => `${l.k}${l.t}`), [' a', ' b']);
});

test('botBuild: a diff folds long runs of kept lines around its changes', () => {
  const before = Array.from({ length: 20 }, (_, i) => `l${i}`).join('\n');
  const after = before.replace('l10', 'L10');
  const h = diffHunks(fileDiff(before, after), 2);
  assert.deepEqual(h[0], { gap: 8 });
  assert.deepEqual(h.at(-1), { gap: 7 });
  assert.equal(h.filter((x) => 'k' in x).length, 6);
  // Nothing changed: shown whole.
  assert.equal(diffHunks(fileDiff('a\nb', 'a\nb')).length, 2);
});

test('botBuild: a new bot needs a free name, a registered repository and a job', () => {
  const bots = [{ id: 'b1', name: 'ci-watch', repo: 'app', job: 'Watch CI' }];
  assert.deepEqual(proposeInput({ name: 'API Status', repo: 'app', job: 'Watch the API' }, bots, ['app']), { botId: null, name: 'api-status', repo: 'app', job: 'Watch the API' });
  assert.deepEqual(proposeInput({ name: 'ci-watch', repo: 'app', job: 'x' }, bots, ['app']), { error: 'taken' });
  assert.deepEqual(proposeInput({ name: 'x!', repo: 'app', job: 'x' }, bots, ['app']), { error: 'name' });
  assert.deepEqual(proposeInput({ name: 'api', repo: 'web', job: 'x' }, bots, ['app']), { error: 'repo' });
  assert.deepEqual(proposeInput({ name: 'api', repo: 'app', job: ' ' }, bots, ['app']), { error: 'job' });
});

test('botBuild: a change names its bot and keeps the bot\'s repository and job', () => {
  const bots = [{ id: 'b1', name: 'ci-watch', repo: 'app', job: 'Watch CI' }];
  assert.deepEqual(proposeInput({ bot: 'ci-watch', repo: 'web', job: 'other' }, bots, ['app']), { botId: 'b1', name: 'ci-watch', repo: 'app', job: 'Watch CI' });
  assert.deepEqual(proposeInput({ bot: 'nope' }, bots, ['app']), { error: 'bot' });
});

test('botBuild: the builder prompt carries the request, the bot it changes and the rules once', () => {
  const p = builderPrompt('Watch the status page', { name: 'status', version: 3, job: 'Status', trouble: 'exit 1' });
  assert.ok(p.startsWith('Watch the status page'));
  assert.match(p, /v3; propose_bot with bot: "status"/);
  assert.match(p, /Its latest failures:\nexit 1/);
  assert.equal(p.split(BUILDER_RULES[0]).length, 2);
  assert.equal(withBuilderRules(p), p);
  assert.ok(withBuilderRules('Make a bot').includes(BUILDER_RULES[0]));
  assert.equal(builderTitle(`${'x'.repeat(80)}\nmore`, 10), `${'x'.repeat(9)}…`);
});

test('botBuild: a builder task goes back to the latest builder Worker', () => {
  const tasks = [
    { role: 'bot-builder' as const, workerId: 'W-1', createdAt: '2026-12-01T00:00:00Z' },
    { role: null, workerId: 'W-2', createdAt: '2026-12-03T00:00:00Z' },
    { role: 'bot-builder' as const, workerId: 'W-3', createdAt: '2026-12-02T00:00:00Z' },
  ];
  assert.equal(lastBuilder(tasks), 'W-3');
  assert.equal(lastBuilder([]), null);
});

test('botBuild: the builder hears the answer, with the reason or the install error', () => {
  assert.match(proposalReply({ name: 'status', version: 2, approved: true }), /approved status v2; it is installed/);
  assert.match(proposalReply({ name: 'status', version: 2, approved: false, reason: 'too often' }), /rejected status v2\. Their words: too often/);
  assert.match(proposalReply({ name: 'status', version: 2, approved: true, error: 'bot.json: missing' }), /could not be installed: bot\.json: missing/);
});

test('botBuild: a bot proposal is answered only on the desktop, never by Away or the phone', () => {
  const d = { source: 'bot' as const, options: [{ label: ALLOW }] };
  assert.deepEqual(awayVerdict(d, { limited: false, rules: {} }), { kind: 'wait', why: 'kind' });
  assert.deepEqual(remoteChoices(say, d), []);
  assert.equal(answersByReply(d, { level: 'summary', stale: false }), false);
  assert.deepEqual(notifyActions(d), []);
  assert.equal(worthRemembering({ ...d, title: 'Bot status v2', answer: 'too often' }), false);
});

test('botBuild: a bot proposal card approves on Enter and rejects on D', () => {
  const d = { source: 'bot' as const, options: [{ label: ALLOW }], code: null };
  assert.equal(decisionKind(d), 'bot');
  assert.equal(keyAnswer(d, { act: 'enter' }), ALLOW);
  assert.equal(keyAnswer(d, { act: 'deny' }), DENY);
  assert.equal(keyAnswer(d, { act: 'pick', n: 1 }), null);
  assert.deepEqual([...decisionKeys(d)], [[ALLOW, '↵'], [DENY, 'D']]);
});

test('botBuild: a proposal\'s answer goes to its Worker only while it has not moved on', () => {
  assert.equal(proposalListener({ status: 'idle' }, null, 'T-1'), 'worker');
  assert.equal(proposalListener({ status: 'running' }, 'T-1', 'T-1'), 'worker');
  assert.equal(proposalListener({ status: 'running' }, 'T-2', 'T-1'), 'dispatcher');
  assert.equal(proposalListener({ status: 'archived' }, null, 'T-1'), 'dispatcher');
  assert.equal(proposalListener(null, null, 'T-1'), 'dispatcher');
  assert.equal(proposalListener({ status: 'running' }, 'T-2', null), 'dispatcher');
  assert.equal(proposalListener({ status: 'idle' }, null, null), 'worker');
});

test('botBuild: a builder at work on a bot is its newest open builder task, with the version it makes', () => {
  const x = (id: string, status: Task['status'], createdAt: string, more: Partial<Task> = {}) => ({ id, role: 'bot-builder' as const, botId: 'b', status, createdAt, workerId: 'W-03', ...more });
  const bot = { id: 'b', watch: { version: 1 } as Bot['watch'] };
  assert.equal(builderAt(bot, [x('T-1', 'done', '1')]), null);
  assert.equal(builderAt(bot, [x('T-1', 'running', '1', { botId: 'other' })]), null);
  assert.equal(builderAt(bot, [x('T-1', 'running', '1', { role: null })]), null);
  const r = builderAt(bot, [x('T-1', 'waiting', '1'), x('T-2', 'queued', '2'), x('T-3', 'failed', '3')]);
  assert.deepEqual([r?.task.id, r?.version], ['T-2', 2]);
  assert.equal(builderAt({ id: 'b' }, [x('T-1', 'running', '1')])?.version, 1);
});

test('botBuild: the Run and Analysis boxes and the Tools tab show every manifest field once', () => {
  // An MCP watch's `mcp` shows as its Run box's Source, Tool and Args rows.
  const all = [...SETTING_BOXES.run, ...SETTING_BOXES.analysis, ...TOOL_KEYS, 'mcp'];
  assert.equal(new Set(all).size, all.length);
  assert.deepEqual([...all].sort(), [...PROPOSAL_KEYS].sort());
});

test('botBuild: a field bot.json left out is a default, one it set otherwise is not; script and every have none', () => {
  const r = checkManifest({ script: 'a.js', every: 15 });
  assert.ok('manifest' in r);
  const m = r.manifest;
  for (const k of ['runtime', 'timeoutSec', 'maxOutputKb', 'analyzeWhen', 'ignore', 'analyst', 'model', 'maxAnalysesPerDay', 'cooldownMin', 'github', 'env', 'requires', 'secrets'] as const) assert.ok(isDefaultSetting(m, k), k);
  assert.equal(isDefaultSetting(m, 'script'), false);
  assert.equal(isDefaultSetting(m, 'every'), false);
  const set = checkManifest({ script: 'a.js', every: 15, timeoutSec: 90, ignore: ['at'], analyzeWhen: 'always', env: { A: 'b' } });
  assert.ok('manifest' in set);
  for (const k of ['timeoutSec', 'ignore', 'analyzeWhen', 'env'] as const) assert.equal(isDefaultSetting(set.manifest, k), false, k);
});

const mcpManifest = (raw: Record<string, unknown> = {}): BotManifest => {
  const r = checkManifest({
    every: 15, requires: ['npx'], secrets: ['SENTRY_TOKEN'],
    mcpServers: { sentry: { command: 'npx', args: ['-y', '@sentry/mcp'], env: { SENTRY_TOKEN: '${SENTRY_TOKEN}' }, tools: ['list_issues'] } },
    mcp: { server: 'sentry', tool: 'list_issues', args: { project: 'web', query: 'is:unresolved' } },
    ...raw,
  });
  if ('error' in r) throw new Error(r.error);
  return r.manifest;
};

test('botBuild: an MCP watch\'s Run box shows its source, tool and arguments in place of script and runtime', () => {
  const m = mcpManifest();
  assert.deepEqual(runRows(m), MCP_RUN_ROWS);
  assert.deepEqual(runRows(manifest({})), SETTING_BOXES.run);
  assert.deepEqual(['source', 'tool', 'args'].map((k) => runValue(m, k as 'source')), ['MCP · sentry', 'list_issues', 'project=web, query=is:unresolved']);
  assert.equal(runValue(m, 'every'), '15');
  assert.equal(isDefaultSetting(m, 'source'), false);
});

test('botBuild: the card lists an MCP bot\'s servers with their values and leaves out the script rows it does not use', () => {
  const rows = proposalRows(null, mcpManifest());
  const keys = rows.map((r) => r.key);
  assert.ok(keys.includes('mcp') && keys.includes('mcpServers'));
  assert.ok(!keys.includes('script') && !keys.includes('runtime'));
  assert.equal(manifestValue(mcpManifest(), 'mcpServers'), 'sentry (npx -y @sentry/mcp) · SENTRY_TOKEN=${SENTRY_TOKEN} · list_issues');
  // A version that moves from a script to MCP shows both sides of each row it changes.
  const moved = proposalRows(manifest({}), mcpManifest());
  assert.deepEqual(['script', 'mcp', 'runtime'].map((k) => moved.find((r) => r.key === k)!.changed), [true, true, true]);
});

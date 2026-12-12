import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  analysisGate, analysisPrompt, checkManifest, cliCandidates, countAnalysis, envValue, dueWatches, flagged, lineDiff, nextWatchRun, normalizeOutput, runtimeCommand, scriptEnv,
  scrubPart, scrubSecrets, secretMargin, shouldAnalyze, trimRuns, watchTrouble, RUNS_KEEP, type BotManifest,
} from '../src/shared/botWatch';
import { botState } from '../src/shared/bots';
import { dayKey } from '../src/shared/automations';

const ok = (raw: unknown): BotManifest => {
  const r = checkManifest(raw);
  if ('error' in r) throw new Error(r.error);
  return r.manifest;
};
const err = (raw: unknown) => {
  const r = checkManifest(raw);
  return 'error' in r ? r.error : null;
};

test('botWatch: a manifest gets its defaults and keeps what it says', () => {
  assert.deepEqual(ok({ script: 'collect.js', every: 15 }), {
    script: 'collect.js', runtime: 'node', every: 15, timeoutSec: 60, maxOutputKb: 256, analyzeWhen: 'changed', ignore: [], secrets: [],
    requires: [], env: {}, mcp: null, mcpServers: {}, github: false, analyst: 'worker', model: '', maxAnalysesPerDay: 6, cooldownMin: 30,
  });
  const m = ok({ script: 'c.py', runtime: 'python', every: 5, timeoutSec: 600, analyzeWhen: 'flag', ignore: ['at', 'items.*.age'], secrets: ['API_TOKEN'], github: true, analyst: 'dispatcher', model: 'claude-sonnet-5-5', cooldownMin: 0 });
  assert.deepEqual([m.runtime, m.analyzeWhen, m.ignore, m.secrets, m.github, m.analyst, m.model, m.cooldownMin], ['python', 'flag', ['at', 'items.*.age'], ['API_TOKEN'], true, 'dispatcher', 'claude-sonnet-5-5', 0]);
});

test('botWatch: a manifest out of bounds is refused with the field first, not clamped', () => {
  assert.match(err(null)!, /^bot\.json/);
  assert.match(err({ every: 15 })!, /^script/);
  assert.match(err({ script: '../x.js', every: 15 })!, /^script/);
  assert.match(err({ script: 'sub/x.js', every: 15 })!, /^script/);
  // A Windows stream name: its body would sit outside the approval's hash.
  assert.match(err({ script: 'a:b.js', every: 15 })!, /^script/);
  assert.match(err({ script: 'x?.js', every: 15 })!, /^script/);
  assert.match(err({ script: 'x.py', every: 15 })!, /^script: a node script/);
  assert.match(err({ script: 'x.js' })!, /^every/);
  assert.match(err({ script: 'x.js', every: 4 })!, /^every/);
  assert.match(err({ script: 'x.js', every: 2.5 })!, /^every/);
  assert.match(err({ script: 'x.js', every: 15, timeoutSec: 601 })!, /^timeoutSec/);
  assert.match(err({ script: 'x.js', every: 15, runtime: 'ruby' })!, /^runtime/);
  assert.match(err({ script: 'x.js', every: 15, analyzeWhen: 'sometimes' })!, /^analyzeWhen/);
  assert.match(err({ script: 'x.js', every: 15, secrets: ['PATH'] })!, /^secrets/);
  assert.match(err({ script: 'x.js', every: 15, secrets: ['OMA_STATE'] })!, /^secrets/);
  assert.match(err({ script: 'x.js', every: 15, secrets: ['lower'] })!, /^secrets/);
  assert.match(err({ script: 'x.js', every: 15, secrets: ['A_B', 'A_B'] })!, /^secrets: each/);
  assert.match(err({ script: 'x.js', every: 15, ignore: ['a..b'] })!, /^ignore/);
  assert.match(err({ script: 'x.js', every: 15, github: 'yes' })!, /^github/);
  assert.match(err({ script: 'x.js', every: 15, model: 'a b' })!, /^model/);
  assert.match(err({ script: 'x.js', every: 15, requires: ['../bin/gh'] })!, /^requires/);
  assert.match(err({ script: 'x.js', every: 15, requires: ['gh', 'gh'] })!, /^requires: each/);
  assert.match(err({ script: 'x.js', every: 15, env: { BASH_ENV: '/tmp/x' } })!, /^env: BASH_ENV/);
  assert.match(err({ script: 'x.js', every: 15, env: { GIT_SSH_COMMAND: 'x' } })!, /^env: GIT_SSH_COMMAND/);
  assert.match(err({ script: 'x.js', every: 15, env: { NODE_TLS_REJECT_UNAUTHORIZED: '0' } })!, /^env: NODE_TLS/);
  assert.match(err({ script: 'x.js', every: 15, env: { GH_TOKEN: 'x' } })!, /^env: GH_TOKEN is a secret/);
  assert.match(err({ script: 'x.js', every: 15, env: { SENTRY_AUTH_TOKEN: 'x' } })!, /is a secret/);
  assert.match(err({ script: 'x.js', every: 15, env: { DB_PASSWORD: 'x' } })!, /is a secret/);
  assert.match(err({ script: 'x.js', every: 15, requires: 'gh' })!, /^requires/);
  assert.match(err({ script: 'x.js', every: 15, env: ['A=1'] })!, /^env/);
  assert.match(err({ script: 'x.js', every: 15, env: { PATH: '/tmp' } })!, /^env: PATH/);
  assert.match(err({ script: 'x.js', every: 15, env: { NODE_OPTIONS: '--require x' } })!, /^env: NODE_OPTIONS/);
  assert.match(err({ script: 'x.js', every: 15, env: { org: 'acme' } })!, /^env: org/);
  assert.match(err({ script: 'x.js', every: 15, env: { A: 1 } })!, /^env: A/);
  assert.match(err({ script: 'x.js', every: 15, env: { A: 'one\ntwo' } })!, /^env: A/);
  assert.match(err({ script: 'x.js', every: 15, secrets: ['TOKEN'], env: { TOKEN: 'x' } })!, /^env: TOKEN is a secret/);
});

const mcpBot = (raw: Record<string, unknown>) => ({
  requires: ['npx'], secrets: ['SENTRY_TOKEN'], every: 15,
  mcpServers: { sentry: { command: 'npx', args: ['-y', '@sentry/mcp'], env: { SENTRY_TOKEN: '${SENTRY_TOKEN}' }, tools: ['list_issues'] } },
  mcp: { server: 'sentry', tool: 'list_issues', args: { project: 'web' } },
  ...raw,
});

test('botWatch: a manifest may watch an MCP tool in place of a script, with its servers kept as written', () => {
  const m = ok(mcpBot({}));
  assert.equal(m.script, '');
  assert.deepEqual(m.mcp, { server: 'sentry', tool: 'list_issues', args: { project: 'web' } });
  assert.deepEqual(m.mcpServers.sentry, { tools: ['list_issues'], command: 'npx', args: ['-y', '@sentry/mcp'], env: { SENTRY_TOKEN: '${SENTRY_TOKEN}' } });
  const web = ok({ script: 'c.js', every: 15, secrets: ['T'], mcpServers: { linear: { url: 'https://mcp.linear.app/mcp', headers: { Authorization: 'Bearer ${T}' }, tools: [] } } });
  assert.deepEqual(web.mcpServers.linear, { tools: [], url: 'https://mcp.linear.app/mcp', headers: { Authorization: 'Bearer ${T}' } });
  assert.equal(web.mcp, null);
});

test('botWatch: an MCP watch is refused with the field first when its source, server or tool is not one bot.json gives', () => {
  assert.match(err(mcpBot({ script: 'c.js' }))!, /^script, mcp/);
  assert.match(err(mcpBot({ mcp: { server: 'other', tool: 'list_issues' } }))!, /^mcp\.server/);
  assert.match(err(mcpBot({ mcp: { server: 'sentry', tool: 'delete_issue' } }))!, /^mcp\.tool: list delete_issue/);
  assert.match(err(mcpBot({ mcp: { server: 'sentry', tool: 'list_issues', args: [] } }))!, /^mcp\.args/);
  assert.match(err(mcpBot({ mcp: 'list_issues' }))!, /^mcp:/);
});

test('botWatch: an MCP server is refused when its name, program, address or credentials are not as the rules say', () => {
  const srv = (def: Record<string, unknown>) => err({ script: 'c.js', every: 15, requires: ['npx'], secrets: ['T'], mcpServers: { s: { tools: [], ...def } } });
  assert.match(err({ script: 'c.js', every: 15, mcpServers: { oma: { url: 'https://a.b', tools: [] } } })!, /^mcpServers: oma/);
  assert.match(err({ script: 'c.js', every: 15, mcpServers: { Big: { url: 'https://a.b', tools: [] } } })!, /^mcpServers: Big/);
  assert.match(err({ script: 'c.js', every: 15, mcpServers: Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'f'].map((n) => [n, { url: 'https://a.b', tools: [] }])) })!, /^mcpServers: an object of up to 5/);
  assert.match(srv({ command: 'uvx' })!, /^mcpServers\.s\.command: list uvx in requires/);
  assert.match(srv({ command: '/usr/bin/npx' })!, /^mcpServers\.s\.command: a program name/);
  assert.match(srv({ command: 'npx', url: 'https://a.b' })!, /^mcpServers\.s: command or url/);
  assert.match(srv({ command: 'npx', args: ['--token=${T}'] })!, /^mcpServers\.s\.args: a secret goes in env/);
  assert.match(srv({ command: 'npx', env: { API_TOKEN: 'abc' } })!, /^mcpServers\.s\.env: API_TOKEN is a secret/);
  assert.match(srv({ command: 'npx', env: { ORG: '${OTHER}' } })!, /^mcpServers\.s\.env: \$\{OTHER\} is not in secrets/);
  assert.match(srv({ command: 'npx', env: { NODE_OPTIONS: '-r x' } })!, /^mcpServers\.s\.env: NODE_OPTIONS/);
  assert.match(srv({ url: 'http://example.com/mcp' })!, /^mcpServers\.s\.url: an https address/);
  assert.match(srv({ url: 'https://me:pw@example.com/mcp' })!, /^mcpServers\.s\.url/);
  assert.match(srv({ url: 'https://a.b', headers: { Authorization: 'Bearer abc' } })!, /^mcpServers\.s\.headers: Authorization carries a credential/);
  assert.match(srv({ url: 'https://a.b', env: { A: '1' } })!, /^mcpServers\.s: args and env only with command/);
  assert.match(srv({ command: 'npx', tools: ['a', 'a'] })!, /^mcpServers\.s\.tools: each name once/);
  assert.equal(srv({ url: 'http://localhost:3000/mcp' }), null);
});

test('botWatch: JSON output is compared without its ignored paths and with its keys sorted', () => {
  const a = normalizeOutput('{"b":1,"at":"10:00","items":[{"id":1,"age":3}]}', ['at', 'items.*.age']);
  const b = normalizeOutput('\uFEFF{ "items": [{ "age": 9, "id": 1 }], "at": "10:05", "b": 1 }\r\n', ['at', 'items.*.age']);
  assert.equal(a.text, b.text);
  assert.equal(a.text, '{\n  "b": 1,\n  "items": [\n    {\n      "id": 1\n    }\n  ]\n}');
  assert.deepEqual(a.json, { b: 1, items: [{ id: 1 }] });
});

test('botWatch: text output is compared without Windows line ends or trailing spaces', () => {
  assert.deepEqual(normalizeOutput('one  \r\ntwo\r\n\r\n'), { text: 'one\ntwo', json: undefined });
  // Looks like JSON but is not: compared as text.
  assert.equal(normalizeOutput('{not json').text, '{not json');
});

test('botWatch: the first run only sets the base; then the manifest decides', () => {
  assert.equal(shouldAnalyze('always', { base: null, hash: 'h', flag: true }), false);
  assert.equal(shouldAnalyze('changed', { base: 'h', hash: 'h', flag: false }), false);
  assert.equal(shouldAnalyze('changed', { base: 'h', hash: 'g', flag: false }), true);
  assert.equal(shouldAnalyze('always', { base: 'h', hash: 'h', flag: false }), true);
  assert.equal(shouldAnalyze('flag', { base: 'h', hash: 'g', flag: false }), false);
  assert.equal(shouldAnalyze('flag', { base: 'h', hash: 'h', flag: true }), true);
  // A flag held back by the gate is still owed on the next run.
  assert.equal(shouldAnalyze('flag', { base: 'h', hash: 'h', flag: false, pending: true }), true);
  assert.equal(flagged({ notify: true }), true);
  assert.equal(flagged({ notify: 'yes' }), false);
  assert.equal(flagged([{ notify: true }]), false);
});

test('botWatch: an analysis waits for the cooldown and stops at the day\'s limit', () => {
  const now = new Date(2026, 11, 10, 12, 0);
  const m = { maxAnalysesPerDay: 2, cooldownMin: 30 };
  assert.equal(analysisGate({}, m, now), 'go');
  assert.equal(analysisGate({ lastAnalysisAt: new Date(now.getTime() - 29 * 60_000).toISOString() }, m, now), 'cooldown');
  assert.equal(analysisGate({ lastAnalysisAt: new Date(now.getTime() - 30 * 60_000).toISOString() }, m, now), 'go');
  assert.equal(analysisGate({ analyses: { day: dayKey(now), n: 2 } }, m, now), 'cap');
  // Yesterday's count does not hold today back.
  assert.equal(analysisGate({ analyses: { day: '2026-12-09', n: 2 } }, m, now), 'go');
  assert.deepEqual(countAnalysis({ analyses: { day: '2026-12-09', n: 2 } }, now), { day: dayKey(now), n: 1 });
  assert.deepEqual(countAnalysis({ analyses: { day: dayKey(now), n: 1 } }, now), { day: dayKey(now), n: 2 });
});

test('botWatch: the diff names lines only before and only now, repeated lines counted, and is cut at its size', () => {
  assert.equal(lineDiff('a\nb\nb\nc', 'a\nb\nc\nd'), '- b\n+ d');
  assert.equal(lineDiff('', 'x'), '+ x');
  assert.equal(lineDiff('same', 'same'), '');
  const long = lineDiff('', Array.from({ length: 100 }, (_, i) => `line ${i}`).join('\n'), 50);
  assert.match(long, /^\+ line 0\n\+ line 1\n\+ line 2\n\+ line 3\n\+ line 4\n… 95 more lines$/);
});

test('botWatch: secrets are hidden wherever they show, longest first, short ones left', () => {
  assert.equal(scrubSecrets('token=abcd1234 and abcd1234x, abc', ['abcd1234', 'abcd1234x', 'abc']), 'token=*** and ***, abc');
  assert.equal(scrubSecrets('nothing', []), 'nothing');
});

test('botWatch: a secret written escaped in JSON output is hidden, raw and after the output is normalised', () => {
  const secret = 'p&ss"wörd\\1';
  // JSON.stringify, Python's json.dumps and PowerShell's ConvertTo-Json each write it differently.
  const outs = [
    JSON.stringify({ token: secret }),
    '{"token": "p&ss\\"w\\u00f6rd\\\\1"}',
    '{"token":"p\\u0026ss\\"wörd\\\\1"}',
  ];
  for (const out of outs) {
    const raw = scrubSecrets(out, [secret]);
    assert.doesNotMatch(raw, /ss|rd/, out);
    assert.ok(!scrubSecrets(normalizeOutput(out).text, [secret]).includes(secret), out);
  }
  assert.ok(secretMargin([secret]) > new TextEncoder().encode(secret).length);
});

test('botWatch: a stream kept in part loses the edge where a secret could be cut, after hiding the whole ones', () => {
  // "héllo" as JSON escapes it ("héllo") is the longest form.
  assert.equal(secretMargin(['abcd1234', 'héllo', 'abc']), 10);
  assert.equal(secretMargin([]), 0);
  // Its last bytes kept: "1234" is what is left of a secret cut at the start.
  assert.equal(scrubPart('1234 xyz abcd1234 and the rest', ['abcd1234'], 'start'), ' *** and the rest');
  // Its first bytes kept: "abcd" is the start of a cut secret.
  assert.equal(scrubPart('abcd1234 here, then abcd', ['abcd1234'], 'end'), '*** here, t');
  assert.equal(scrubPart('abcd1234 whole', ['abcd1234'], null), '*** whole');
  assert.equal(scrubPart('no secrets', [], 'end'), 'no secrets');
});

test('botWatch: a script keeps only the allowed environment names, and what the run adds', () => {
  const env = scriptEnv({ Path: 'C:\\bin', HOME: '/h', ANTHROPIC_API_KEY: 'k', GH_TOKEN: 'g', HTTPS_PROXY: 'p', SystemRoot: 'C:\\Windows', X: undefined }, { OMA_STATE: '/s', API_TOKEN: 't' });
  assert.deepEqual(env, { Path: 'C:\\bin', HOME: '/h', HTTPS_PROXY: 'p', SystemRoot: 'C:\\Windows', OMA_STATE: '/s', API_TOKEN: 't' });
});

test('botWatch: node runs on the app\'s own Electron, the others from the PATH with no shell', () => {
  const o = { execPath: '/app/electron', platform: 'darwin', pwsh: null };
  assert.deepEqual(runtimeCommand('node', 'c.js', o), { cmd: '/app/electron', args: ['c.js'], env: { ELECTRON_RUN_AS_NODE: '1' } });
  assert.equal(runtimeCommand('python', 'c.py', o).cmd, 'python3');
  assert.equal(runtimeCommand('python', 'c.py', { ...o, platform: 'win32' }).cmd, 'python');
  assert.equal(runtimeCommand('pwsh', 'c.ps1', { ...o, platform: 'win32' }).cmd, 'powershell.exe');
  assert.equal(runtimeCommand('pwsh', 'c.ps1', { ...o, platform: 'win32', pwsh: 'C:\\pwsh.exe' }).cmd, 'C:\\pwsh.exe');
  assert.deepEqual(runtimeCommand('pwsh', 'c.ps1', o).args.slice(-2), ['-File', 'c.ps1']);
  assert.deepEqual(runtimeCommand('bash', 'c.sh', o), { cmd: 'bash', args: ['c.sh'], env: {} });
});

test('botWatch: failures in a row push the next run back, up to an hour, never sooner than its interval', () => {
  const now = new Date('2026-12-10T00:00:00Z');
  const after = (every: number, fails: number) => (Date.parse(nextWatchRun(every, fails, now)) - now.getTime()) / 60_000;
  assert.equal(after(15, 0), 15);
  assert.equal(after(15, 1), 30);
  assert.equal(after(15, 3), 60);
  assert.equal(after(90, 2), 90);
});

test('botWatch: the history keeps the last runs of the past week once it grows too long', () => {
  const now = new Date('2026-12-10T00:00:00Z');
  const line = (daysAgo: number) => JSON.stringify({ at: new Date(now.getTime() - daysAgo * 86_400_000).toISOString() });
  assert.equal(trimRuns(Array.from({ length: RUNS_KEEP + 100 }, () => line(0)), now), null);
  const lines = [...Array.from({ length: 300 }, () => line(9)), ...Array.from({ length: 400 }, () => line(8)), ...Array.from({ length: 300 }, () => line(1))];
  const kept = trimRuns(lines, now)!;
  assert.equal(kept.length, 300);
});

test('botWatch: a watch whose files changed or that keeps failing shows on the bot\'s dot', () => {
  const home = { needs: [], progress: [], waiting: [] };
  assert.equal(watchTrouble(undefined), null);
  assert.equal(watchTrouble({ fails: 2 }), null);
  assert.equal(botState({ paused: false, watch: { version: 1, sha256: 'x', nextRunAt: null, fails: 3 } }, home), 'error');
  assert.equal(botState({ paused: false, watch: { version: 1, sha256: 'x', nextRunAt: null, blocked: true, fails: 3 } }, home), 'approval');
  assert.equal(botState({ paused: true, watch: { version: 1, sha256: 'x', nextRunAt: null, blocked: true } }, home), 'paused');
});

test('botWatch: the analysis task is told the guide, the change, where the output is and not to change code', () => {
  const p = analysisPrompt({ bot: { name: 'status', repo: '', job: 'Watch the status page.' }, guide: 'Only outages matter.', diff: '+ "down": true', outFile: '/o/new.txt', baseFile: '/o/base.txt', memory: '', why: 'changed', truncated: true });
  assert.match(p, /^\[Bot: status\] .*Its output changed/);
  assert.match(p, /Repository: \(none\)/);
  assert.match(p, /Only outages matter\./);
  assert.match(p, /\+ "down": true/);
  assert.match(p, /\/o\/new\.txt \(cut at the size limit\).*\/o\/base\.txt/);
  assert.match(p, /tell_dispatcher/);
});

test('botWatch: an analysis task is told the bot\'s MCP tools it may call, and nothing when it has none', () => {
  const x = { bot: { name: 's', repo: '', job: 'j' }, guide: '', diff: '', outFile: '/o', baseFile: '/b', memory: '', why: 'changed' as const, truncated: false };
  assert.match(analysisPrompt({ ...x, mcpTools: ['mcp__bot-sentry__list_issues'] }), /MCP tools you may call: mcp__bot-sentry__list_issues\./);
  assert.doesNotMatch(analysisPrompt(x), /MCP tools/);
});

test('botWatch: due watches start longest overdue first, in the free slots only', () => {
  const now = new Date('2026-12-10T10:00:00Z');
  const w = (at: string | null, more: Record<string, unknown> = {}) => ({ version: 1, sha256: 'x', nextRunAt: at, baseHash: null, fails: 0, blocked: false, pending: false, ...more }) as never;
  const bots = [
    { id: 'a', paused: false, watch: w('2026-12-10T09:59:00Z') },
    { id: 'b', paused: false, watch: w('2026-12-10T09:00:00Z') },
    { id: 'c', paused: false, watch: w('2026-12-10T09:30:00Z') },
    { id: 'later', paused: false, watch: w('2026-12-10T11:00:00Z') },
    { id: 'paused', paused: true, watch: w('2026-12-10T08:00:00Z') },
    { id: 'blocked', paused: false, watch: w('2026-12-10T08:00:00Z', { blocked: true }) },
    { id: 'none', paused: false },
  ];
  assert.deepEqual(dueWatches(bots, now, new Set(), 2), ['b', 'c']);
  assert.deepEqual(dueWatches(bots, now, new Set(['b']), 2), ['c', 'a']);
  assert.deepEqual(dueWatches(bots, now, new Set(), 0), []);
});

test('botWatch: a manifest keeps the programs it requires and its plain environment values', () => {
  const m = ok({ script: 'x.js', every: 15, requires: ['gh', 'sentry-cli'], env: { SENTRY_ORG: 'acme', SENTRY_URL: 'https://sentry.io' } });
  // A name that only contains a credential word inside another word stays a plain value.
  assert.deepEqual(ok({ script: 'x.js', every: 15, env: { AUTHOR: 'me', KEYS_DIR: 'k' } }).env, { AUTHOR: 'me', KEYS_DIR: 'k' });
  assert.deepEqual(m.requires, ['gh', 'sentry-cli']);
  assert.deepEqual(m.env, { SENTRY_ORG: 'acme', SENTRY_URL: 'https://sentry.io' });
});

test('botWatch: a required program is looked for in each PATH folder, with its Windows endings', () => {
  assert.deepEqual(cliCandidates('gh', { path: '/usr/bin:/opt/bin/', pathext: '', platform: 'darwin' }), ['/usr/bin/gh', '/opt/bin/gh']);
  assert.deepEqual(cliCandidates('gh', { path: 'C:\\bin;"C:\\Program Files\\gh";', pathext: '.EXE;.CMD', platform: 'win32' }),
    ['C:\\bin\\gh.exe', 'C:\\bin\\gh.cmd', 'C:\\Program Files\\gh\\gh.exe', 'C:\\Program Files\\gh\\gh.cmd']);
  // A name with its ending is tried as it is first.
  assert.deepEqual(cliCandidates('gh.exe', { path: 'C:\\bin', pathext: '.EXE', platform: 'win32' }), ['C:\\bin\\gh.exe', 'C:\\bin\\gh.exe.exe']);
  assert.deepEqual(cliCandidates('gh', { path: '', pathext: '', platform: 'linux' }), []);
});

test('botWatch: an environment value is found without case on Windows only', () => {
  assert.equal(envValue({ Path: 'C:\\bin' }, 'PATH', 'win32'), 'C:\\bin');
  assert.equal(envValue({ Path: '/bin' }, 'PATH', 'linux'), '');
  assert.equal(envValue({ PATH: '/bin' }, 'PATH', 'linux'), '/bin');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AWAY_LOCKED_RULES, AWAY_RULES, awayChoice, awayExpired, awayLock, awayReturn, awayReversible, awayUntil, awayVerdict,
  cleanAwayHours, cleanAwayRules, endRun, insideDir, withEntry, withHeld, type AwayInput,
} from '../src/shared/awayMode';
import { ASK_RULES } from '../src/shared/grants';
import { BOT_DRY_RUN_TOOL } from '../src/shared/botBuild';
import { ALLOW, type AwayEntry, type AwayRun, type PrChecks } from '../src/shared/types';

const WT = 'D:\\work\\wt\\W-01';
const POSIX = '/home/u/wt/W-01';
const base: AwayInput = { limited: false, rules: {} };
/** A one-command line; a rule is taken to be about that command. */
const perm = (command: string, rule: string | null = null, x: Partial<AwayInput> = {}, cwd = POSIX) =>
  awayVerdict({ source: 'permission' }, { ...base, ...x, act: { tool: 'Bash', input: { command }, cwd, rule, matches: rule ? [{ rule, cmds: [0] }] : [] } });
const PR = 'https://github.com/o/r/pull/12';
const green: PrChecks = { ci: 'passing', failed: [], conflicts: false, review: null };

test('awayMode: a plan is approved and a Worker question goes to the Dispatcher', () => {
  assert.deepEqual(awayVerdict({ source: 'plan' }, base), { kind: 'auto', answer: ALLOW });
  assert.deepEqual(awayVerdict({ source: 'question' }, base), { kind: 'judge' });
});

test('awayMode: the plan of a bot whose permission is plan waits for the user', () => {
  assert.deepEqual(awayVerdict({ source: 'plan' }, { ...base, botPlan: true }), { kind: 'wait', why: 'kind' });
  assert.deepEqual(awayVerdict({ source: 'plan' }, { ...base, botPlan: false }), { kind: 'auto', answer: ALLOW });
});

test('awayMode: a bot builder\'s dry run waits for the user, whatever the rules say', () => {
  const act = { tool: BOT_DRY_RUN_TOOL, input: { dir: `${POSIX}/draft` }, cwd: POSIX, rule: null, matches: [] };
  assert.deepEqual(awayVerdict({ source: 'permission' }, { ...base, act }), { kind: 'wait', why: 'kind' });
});

test('awayMode: the Dispatcher\'s own questions and the CI question wait', () => {
  assert.deepEqual(awayVerdict({ source: 'dispatcher' }, base), { kind: 'wait', why: 'kind' });
  assert.deepEqual(awayVerdict({ source: 'dispatcher', kind: 'ci' }, base), { kind: 'wait', why: 'kind' });
});

test('awayMode: a usage limit pauses Away and everything waits', () => {
  assert.deepEqual(awayVerdict({ source: 'plan' }, { ...base, limited: true }), { kind: 'wait', why: 'limit' });
  assert.deepEqual(awayVerdict({ source: 'question' }, { ...base, limited: true }), { kind: 'wait', why: 'limit' });
});

test('awayMode: a permission with no call to read waits', () => {
  assert.deepEqual(awayVerdict({ source: 'permission' }, base), { kind: 'wait', why: 'kind' });
});

test('awayMode: a call that only reads or writes inside the worktree is allowed', () => {
  assert.equal(perm('ls src').kind, 'auto');
  assert.equal(perm('mkdir -p out/notes').kind, 'auto');
  assert.equal(perm('git commit -m "Fix it"').kind, 'auto');
  assert.equal(perm('cat ./README.md > out/copy.md').kind, 'auto');
  assert.equal(awayVerdict({ source: 'permission' }, { ...base, act: { tool: 'Edit', input: { file_path: `${WT}\\src\\a.ts` }, cwd: WT, rule: null } }).kind, 'auto');
  assert.equal(awayVerdict({ source: 'permission' }, { ...base, act: { tool: 'Write', input: { file_path: 'd:/work/wt/w-01/out/b.md' }, cwd: WT, rule: null } }).kind, 'auto');
});

test('awayMode: a call that reaches outside the worktree, the network or deletes waits', () => {
  assert.deepEqual(perm('npm install left-pad'), { kind: 'wait', why: 'code' });
  assert.deepEqual(perm('git reset --hard HEAD~1'), { kind: 'wait', why: 'outside' });
  assert.deepEqual(perm('rm -rf build'), { kind: 'wait', why: 'outside' });
  assert.deepEqual(perm('cat /etc/hosts'), { kind: 'wait', why: 'outside' });
  assert.deepEqual(perm('cp a.txt ../other/a.txt'), { kind: 'wait', why: 'outside' });
  assert.deepEqual(perm('echo hi > ~/notes.txt'), { kind: 'wait', why: 'outside' });
  assert.deepEqual(perm('some-unknown-tool --go'), { kind: 'wait', why: 'outside' });
  assert.deepEqual(awayVerdict({ source: 'permission' }, { ...base, act: { tool: 'Edit', input: { file_path: 'D:\\work\\other\\a.ts' }, cwd: WT, rule: null } }), { kind: 'wait', why: 'outside' });
  assert.deepEqual(awayVerdict({ source: 'permission' }, { ...base, act: { tool: 'WebFetch', input: { url: 'https://x.dev' }, cwd: WT, rule: null } }), { kind: 'wait', why: 'outside' });
  assert.deepEqual(awayVerdict({ source: 'permission' }, { ...base, act: { tool: 'Edit', input: { file_path: 'a.ts' }, cwd: null, rule: null } }), { kind: 'wait', why: 'outside' });
});

test('awayMode: locked kinds wait whatever the rules say', () => {
  const all: AwayInput['rules'] = Object.fromEntries(ASK_RULES.map((r) => [r, 'allow']));
  const lock = (command: string) => perm(command, null, { rules: all });
  assert.deepEqual(lock('git push --force origin feature'), { kind: 'wait', why: 'locked', lock: 'forcePush' });
  assert.deepEqual(lock('git push --force-with-lease'), { kind: 'wait', why: 'locked', lock: 'forcePush' });
  assert.deepEqual(lock('git push -fu origin x'), { kind: 'wait', why: 'locked', lock: 'forcePush' });
  assert.deepEqual(lock('git push origin +main'), { kind: 'wait', why: 'locked', lock: 'forcePush' });
  assert.deepEqual(lock('git push origin --delete old-branch'), { kind: 'wait', why: 'locked', lock: 'remoteDelete' });
  assert.deepEqual(lock('git push origin :refs/tags/v1'), { kind: 'wait', why: 'locked', lock: 'remoteDelete' });
  assert.deepEqual(lock('gh api -X DELETE repos/o/r/git/refs/heads/x'), { kind: 'wait', why: 'locked', lock: 'remoteDelete' });
  assert.deepEqual(lock('npm publish'), { kind: 'wait', why: 'locked', lock: 'release' });
  assert.deepEqual(lock('gh release create v1.2.0'), { kind: 'wait', why: 'locked', lock: 'release' });
  assert.deepEqual(lock('vercel --prod'), { kind: 'wait', why: 'locked', lock: 'release' });
  assert.deepEqual(lock('gh pr comment 12 --body hi'), { kind: 'wait', why: 'locked', lock: 'message' });
  assert.deepEqual(lock('curl -X POST https://hooks.slack.com/x -d @m.json'), { kind: 'wait', why: 'locked', lock: 'message' });
  assert.deepEqual(lock('cat .env'), { kind: 'wait', why: 'locked', lock: 'secret' });
  assert.deepEqual(lock('gh auth token'), { kind: 'wait', why: 'locked', lock: 'secret' });
  assert.deepEqual(lock('rm -rf /tmp/cache'), { kind: 'wait', why: 'locked', lock: 'outsideDelete' });
  assert.equal(awayLock('PowerShell', { command: 'Remove-Item -Recurse ..\\sibling' }, WT), 'outsideDelete');
  assert.equal(awayLock('PowerShell', { command: 'Remove-Item -Recurse .\\build' }, WT), null);
  assert.deepEqual(awayVerdict({ source: 'permission' }, { ...base, act: { tool: 'Read', input: { file_path: `${WT}\\.env.local` }, cwd: WT, rule: null } }), { kind: 'wait', why: 'locked', lock: 'secret' });
  assert.deepEqual(awayVerdict({ source: 'permission' }, { ...base, act: { tool: 'mcp__slack__send_message', input: {}, cwd: WT, rule: null } }), { kind: 'wait', why: 'locked', lock: 'message' });
});

test('awayMode: a delete inside the worktree is not locked, and a pull request may be opened', () => {
  assert.equal(awayLock('Bash', { command: 'rm -rf build' }, POSIX), null);
  assert.equal(awayLock('Bash', { command: 'gh pr create --fill' }, POSIX), null);
  assert.equal(awayLock('Bash', { command: 'git push origin feature' }, POSIX), null);
});

test('awayMode: an always-ask rule goes by its own setting, and waits by default', () => {
  assert.deepEqual(perm('git push origin main', 'ask.pushMain'), { kind: 'wait', why: 'rule' });
  assert.deepEqual(perm('git push origin main', 'ask.pushMain', { rules: { 'ask.pushMain': 'judge' } }), { kind: 'judge' });
  assert.deepEqual(perm('git push origin main', 'ask.pushMain', { rules: { 'ask.pushMain': 'allow' } }), { kind: 'auto', answer: ALLOW });
});

test('awayMode: a locked rule waits even when a setting for it was written by hand', () => {
  assert.deepEqual(perm('helm upgrade app ./chart', 'ask.deploy', { rules: { 'ask.deploy': 'allow' } }), { kind: 'wait', why: 'locked', lock: 'release' });
  assert.deepEqual(perm('x', 'ask.unread', { rules: { 'ask.unread': 'allow' } }), { kind: 'wait', why: 'locked' });
  assert.equal(awayChoice({ 'ask.rmHome': 'allow' }, 'ask.rmHome'), 'wait');
});

test('awayMode: a PR merge goes ahead only with CI green', () => {
  assert.deepEqual(perm('gh pr merge 12 --squash', 'ask.merge', { pr: green, prUrl: PR }), { kind: 'auto', answer: ALLOW });
  assert.deepEqual(perm('gh pr merge 12 --squash', 'ask.merge', { pr: { ...green, ci: 'pending' }, prUrl: PR }), { kind: 'wait', why: 'ci' });
  assert.deepEqual(perm('gh pr merge 12 --squash', 'ask.merge', { pr: { ...green, conflicts: true }, prUrl: PR }), { kind: 'wait', why: 'ci' });
  assert.deepEqual(perm('gh pr merge 12 --squash', 'ask.merge', { pr: { ...green, ci: 'none' }, prUrl: PR }), { kind: 'wait', why: 'ci' });
  assert.deepEqual(perm('gh pr merge 12 --squash', 'ask.merge', { prUrl: PR }), { kind: 'wait', why: 'ci' });
  assert.deepEqual(perm('gh pr merge 12 --squash', 'ask.merge', { pr: green }), { kind: 'wait', why: 'pr' });
});

test('awayMode: the rules with a setting are the always-ask rules that are neither locked nor the merge', () => {
  assert.deepEqual([...AWAY_RULES], ['ask.pushMain', 'ask.drop', 'ask.delete', 'ask.prodDb', 'ask.apiDelete']);
  for (const r of ASK_RULES) assert.equal(AWAY_RULES.includes(r) || AWAY_LOCKED_RULES.includes(r) || r === 'ask.merge', true, r);
});

test('awayMode: settings keep only known rules and choices, and known lengths', () => {
  assert.deepEqual(cleanAwayRules({ 'ask.pushMain': 'judge', 'ask.drop': 'wait', 'ask.forcePush': 'allow', 'ask.x': 'allow', 'ask.delete': 'yes' }), { 'ask.pushMain': 'judge' });
  assert.deepEqual(cleanAwayRules(null), {});
  assert.equal(cleanAwayHours(4), 4);
  assert.equal(cleanAwayHours('2'), 2);
  assert.equal(cleanAwayHours(3), 0);
});

test('awayMode: a path is inside the folder only when it stays there', () => {
  assert.equal(insideDir(WT, 'src/a.ts'), true);
  assert.equal(insideDir(WT, 'D:/WORK/wt/W-01/x'), true);
  assert.equal(insideDir(WT, 'D:\\work\\wt\\W-012\\x'), false);
  assert.equal(insideDir(POSIX, '/home/u/wt/W-01/../W-02/a'), false);
  assert.equal(insideDir(POSIX, '/HOME/u/wt/W-01/a'), false);
  assert.equal(insideDir(POSIX, 'a/../b'), true);
  assert.equal(insideDir(POSIX, '$HOME/x'), false);
  assert.equal(insideDir(null, 'a'), false);
  assert.equal(awayReversible('Glob', { pattern: '**/*.ts' }, POSIX), true);
});

test('awayMode: a run ends at its time and its digest lists what still waits and what was settled', () => {
  const since = Date.parse('2026-12-09T10:00:00Z');
  assert.equal(awayUntil(since, 0), null);
  assert.equal(awayUntil(since, 2), '2026-12-09T12:00:00.000Z');
  let run: AwayRun = { since: new Date(since).toISOString(), until: awayUntil(since, 1), handled: [], held: [] };
  assert.equal(awayExpired(run, since + 59 * 60_000), false);
  assert.equal(awayExpired(run, since + 60 * 60_000), true);
  assert.equal(awayExpired({ until: null }, since + 99 * 3600_000), false);
  const e = (id: string, by: AwayEntry['by']): AwayEntry => ({ id, source: 'permission', workerId: 'W-01', taskId: 'T-1', title: 'Run', code: '$ ls', at: run.since, by, answer: ALLOW, reason: by === 'dispatcher' ? 'Inside the task' : null });
  run = withEntry(withEntry(withEntry(run, e('a', 'rule')), e('b', 'dispatcher')), e('a', 'rule'));
  run = withHeld(withHeld(withHeld(run, 'h1'), 'h2'), 'h1');
  assert.deepEqual(run.handled.map((x) => x.id), ['b', 'a']);
  assert.deepEqual(run.held, ['h1', 'h2']);
  const ended = endRun(run, '2026-12-09T13:00:00Z');
  assert.equal(ended.endedAt, run.until);
  const back = awayReturn(ended, [{ id: 'h1', status: 'pending' }, { id: 'h2', status: 'answered' }], since + 5 * 3600_000);
  assert.deepEqual(back, { minutes: 60, waiting: ['h1'], handled: [ended.handled[1], ended.handled[0]] });
  assert.equal(endRun({ ...run, until: null }, '2026-12-09T11:12:00Z').endedAt, '2026-12-09T11:12:00Z');
});

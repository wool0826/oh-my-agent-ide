import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { alwaysAskHook, awayAct, selfMergeGate, selfMergeHook } from '../src/main/agents/permissions';
import { awayVerdict } from '../src/shared/awayMode';
import type { PrChecks } from '../src/shared/types';

// The user has switched the merge rule off, as on the machine where T-0387 found a merge refused by auto mode.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-awayhook-'));
process.env.OMA_DATA_DIR = tmp;
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({ home: path.join(tmp, 'home'), language: 'en', accounts: [], askOff: ['ask.merge', 'ask.pushMain'] }));

const WT = 'D:/work/repo';
const PR = 'https://github.com/o/r/pull/12';
const green: PrChecks = { ci: 'passing', failed: [], conflicts: false, review: null };
const merge = { command: 'gh pr merge 12 --squash' };

async function decide(away: boolean, input: Record<string, unknown>) {
  const hook = alwaysAskHook(() => (away ? { cwd: WT } : null)).hooks[0];
  const out = await hook({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: input } as never, undefined, { signal: new AbortController().signal });
  return (out as { hookSpecificOutput?: { permissionDecision?: string } }).hookSpecificOutput?.permissionDecision ?? null;
}

test('awayHook: while away a PR merge is asked about even with its rule switched off, so auto mode cannot refuse it (T-0387 F3)', async () => {
  assert.equal(await decide(true, merge), 'ask');
  assert.equal(await decide(false, merge), null);
  assert.equal(await decide(true, { command: 'git status' }), null);
  // Another rule the user switched off stays off.
  assert.equal(await decide(true, { command: 'git push origin main' }), null);
});

test('awayHook: the merge it asks about goes by the merge rule: the task\'s own PR with CI green', () => {
  const act = awayAct('Bash', merge, WT);
  assert.ok(act.matches?.some((m) => m.rule === 'ask.merge'));
  const x = { limited: false, rules: {}, act, prUrl: PR };
  assert.deepEqual(awayVerdict({ source: 'permission' }, { ...x, pr: green }), { kind: 'auto', answer: 'allow' });
  assert.equal(awayVerdict({ source: 'permission' }, { ...x, pr: { ...green, ci: 'pending' } }).kind, 'wait');
  assert.equal(awayVerdict({ source: 'permission' }, { ...x, act: awayAct('Bash', { command: 'gh pr merge 13 --squash' }, WT), pr: green }).kind, 'wait');
});

test('awayHook: a Worker\'s own PR merge is refused for request_merge, whatever the merge rule\'s switch (T-0537)', async () => {
  const why = 'Refused: merges go through the app\'s merge queue';
  let looked = 0;
  const own = { why, branch: 'agent/t-1', prUrl: async () => { looked++; return 'https://github.com/o/r/pull/12'; } };
  const run = async (command: string, self: typeof own | null = own) => {
    const out = await selfMergeHook(() => self).hooks[0]({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } } as never, undefined, { signal: new AbortController().signal });
    return (out as { hookSpecificOutput?: { permissionDecision?: string; permissionDecisionReason?: string } }).hookSpecificOutput ?? null;
  };
  assert.deepEqual(await run('gh pr merge --squash'), { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: why });
  assert.equal((await run('gh pr merge agent/t-1 --squash'))?.permissionDecision, 'deny');
  assert.equal(looked, 0);
  assert.equal((await run('gh pr merge 12 --squash'))?.permissionDecision, 'deny');
  assert.equal((await run('git push && gh api -X PUT repos/o/r/pulls/12/merge'))?.permissionDecision, 'deny');
  assert.equal((await run('gh api graphql -f query=\'mutation { mergePullRequest(input: {pullRequestId: "X"}) { clientMutationId } }\''))?.permissionDecision, 'deny');
  // Another PR (a dependency bump the task was asked to merge): the merge rule decides as before.
  assert.equal(await run('gh pr merge 99 --squash'), null);
  assert.equal(await run('gh pr merge https://github.com/o/r/pull/99'), null);
  assert.equal(await run('gh pr view 12 --json state'), null);
  // A task the queue cannot take (no branch of its own, no registered repository).
  assert.equal(await run('gh pr merge --squash', null), null);
  assert.equal((await selfMergeGate('PowerShell', { command: 'gh pr merge 12' }, () => own))?.deny, why);
  assert.equal(await selfMergeGate('Read', { file_path: 'gh pr merge' }, () => own), null);
});

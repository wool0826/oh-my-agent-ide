import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { alwaysAskHook, awayAct, selfMergeGate, selfMergeHook } from '../src/main/agents/permissions';
import { awayVerdict } from '../src/shared/awayMode';
import { sessionHosts } from '../src/shared/ghHost';
import type { PrChecks } from '../src/shared/types';

// The user has switched the merge rule off, as on the machine where T-0387 found a merge refused by auto mode.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-awayhook-'));
process.env.OMA_DATA_DIR = tmp;
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({ home: path.join(tmp, 'home'), language: 'en', accounts: [], askOff: ['ask.merge', 'ask.pushMain', 'ask.forcePush'] }));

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

test('awayHook: a locked rule the user switched off still refuses while away (T-0717)', () => {
  const act = awayAct('Bash', { command: 'gh api -X PATCH repos/o/r/git/refs/heads/main -F force=true' }, WT);
  assert.ok(act.matches?.some((m) => m.rule === 'ask.forcePush'));
  assert.deepEqual(awayVerdict({ source: 'permission' }, { limited: false, rules: {}, act }), { kind: 'refuse', why: 'locked', rule: 'ask.forcePush' });
});

test('awayHook: the merge it asks about goes by the merge rule: the task\'s own PR with CI green', () => {
  const act = awayAct('Bash', merge, WT);
  assert.ok(act.matches?.some((m) => m.rule === 'ask.merge'));
  const x = { limited: false, rules: {}, act, prUrl: PR, hosts: sessionHosts('github.com') };
  assert.deepEqual(awayVerdict({ source: 'permission' }, { ...x, pr: green }), { kind: 'auto', answer: 'allow' });
  assert.equal(awayVerdict({ source: 'permission' }, { ...x, pr: { ...green, ci: 'pending' } }).kind, 'refuse');
  assert.equal(awayVerdict({ source: 'permission' }, { ...x, act: awayAct('Bash', { command: 'gh pr merge 13 --squash' }, WT), pr: green }).kind, 'refuse');
});

test('awayHook: a Worker\'s own PR merge is refused for request_merge, whatever the merge rule\'s switch (T-0537)', async () => {
  const why = 'Refused: merges go through the app\'s merge queue';
  let looked = 0;
  const own = { why, branch: 'agent/t-1', host: 'github.com', prUrl: async () => { looked++; return 'https://github.com/o/r/pull/12'; } };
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

const refusal = async (command: string, tool = 'Bash') => (await selfMergeGate(tool, { command }, () => ({
  why: 'Refused.', branch: 'agent/t-1', host: 'github.com', prUrl: async () => 'https://github.com/o/r/pull/7',
})))?.deny ?? null;

test('awayHook: a merge whose PR the line does not say may be its own, so it is refused (T-0603)', async () => {
  for (const line of [
    'gh pr merge "$PR" --squash', 'PR=7; gh pr merge $PR --squash', 'gh pr merge ${PR} --squash --admin',
    'gh pr merge "$(git branch --show-current)" --squash', 'gh pr merge $(gh pr view --json number --jq .number) --squash', 'gh pr merge `cat pr.txt`',
    'echo 7 | xargs gh pr merge --squash', 'gh pr list --json number --jq ".[].number" | xargs -I{} gh pr merge {} --squash',
    'for n in 7 8; do gh pr merge $n --squash; done', 'gh pr merge {7,8} --squash',
    'gh api -X PUT "repos/o/r/pulls/$PR/merge"', 'gh api -X PUT "repos/o/r/pulls/$(cat pr.txt)/merge" -f merge_method=squash',
    'X=min; gh pr merge 7 --ad$X', 'gh pr merge 7 --{admin,squash}', 'gh pr merge 7 -$X', 'gh api -iX PUT repos/o/r/pulls/$PR/merge',
  ]) assert.match(await refusal(line) ?? 'let through', /^Refused\. To merge another PR, write its number/, line);
  assert.match(await refusal('gh api -X PUT "$URL"') ?? 'let through', /^Refused\./);
  assert.match(await refusal('$pr = 7; gh pr merge $pr --squash', 'PowerShell') ?? 'let through', /^Refused\./);
  assert.match(await refusal('gh pr merge $(git branch --show-current)', 'PowerShell') ?? 'let through', /^Refused\./);
});

test('awayHook: every way to write a PR of the task is read as that PR (T-0603)', async () => {
  for (const line of [
    'gh pr merge 7', 'gh pr merge "#7" --squash', 'gh pr merge 007 --squash', 'gh pr merge https://github.com/o/r/pull/7/files --squash', 'gh pr merge o:agent/t-1 --squash',
    'gh pr merge --squash --body "done" 7', 'gh pr merge -R o/r 7', 'bash -c "gh pr merge 7 --squash"', 'true && (gh pr merge 7)',
    'gh api -X PUT "repos/{owner}/{repo}/pulls/7/merge"', 'gh api -X PUT repos/$REPO/pulls/7/merge', 'gh api -X PUT "repos/$(gh repo view --json nameWithOwner -q .nameWithOwner)/pulls/7/merge"',
    'gh pr merge 99 --squash; gh pr merge 7 --squash', 'gh pr merge +7 --squash', 'gh pr merge "#+7"',
    // The method in a group of one-letter options, as a value, or in a variable of its own.
    'gh api -iX PUT repos/o/r/pulls/7/merge', 'gh api -iXPUT repos/o/r/pulls/7/merge', 'gh api -X=PUT repos/o/r/pulls/7/merge', 'gh api -iX=PUT repos/o/r/pulls/7/merge', 'gh api -iH "a: b" -XPUT repos/o/r/pulls/7/merge',
    'gh api -if merge_method=squash -X PUT repos/o/r/pulls/7/merge', 'O="-X PUT"; gh api $O repos/o/r/pulls/7/merge', 'gh api repos/o/r/pulls/7/merge $O', 'gh api {-XPUT,repos/o/r/pulls/7/merge}', 'gh api --$X repos/o/r/pulls/7/merge',
    // A GraphQL call that sends what the line keeps elsewhere.
    `Q='mutation{mergePullRequest(input:{pullRequestId:"X"}){clientMutationId}}'; gh api graphql -f query="$Q"`, `gh api graphql -f query="$(cat <<'EOF'\nmutation{enablePullRequestAutoMerge(input:{pullRequestId:"X"}){clientMutationId}}\nEOF\n)"`,
    // The second merge names a node id, which says no PR.
    `gh pr merge 99; gh api graphql -f query='mutation { mergePullRequest(input: {pullRequestId: "X"}) { clientMutationId } }'`,
  ]) assert.match(await refusal(line) ?? 'let through', /^Refused\./, line);
});

test('awayHook: another PR written out, and a line that merges nothing, are not refused (T-0603)', async () => {
  for (const line of [
    'gh pr merge 99 --squash', 'gh pr merge 99 --squash --body "$BODY"', 'cd "$DIR" && gh pr merge 99', 'gh api -X PUT repos/$REPO/pulls/99/merge',
    'gh pr view "$PR" --json state', 'gh api "repos/o/r/pulls/$PR" --jq .merged', 'gh api -X PATCH "repos/o/r/pulls/$PR" -f title=x',
    'gh pr merge 99 --squash -t"$TITLE"', 'gh api repos/o/r/pulls/7/merge', 'gh api -i repos/o/r/pulls/7/merge --jq "$Q"', 'gh api "$URL"', 'gh api "repos/$REPO/pulls" --paginate', 'gh api graphql -f query="$Q"', 'gh api graphql -F number="$N" -f query=\'{repository(owner:"o",name:"r"){id}}\'',
    'git merge "$BRANCH"', 'echo "gh pr merge $PR"', 'git commit -m "gh pr merge 7"',
  ]) assert.equal(await refusal(line), null, line);
});

test('awayHook: while away a merge whose PR the line does not say is refused, though the PR of the task is green (T-0603)', () => {
  const x = { limited: false, rules: {}, prUrl: PR, pr: green, hosts: sessionHosts('github.com') };
  for (const line of ['gh pr merge "$PR" --squash', 'gh pr merge $(cat pr.txt) --squash', 'gh api -X PUT "repos/o/r/pulls/$PR/merge"', 'gh pr merge 12 --squash; gh pr merge $N', 'gh pr merge 12 --ad$X', 'X=min; gh pr merge 12 --ad$X', 'gh pr merge 12 --{admin,squash}'])
    assert.equal(awayVerdict({ source: 'permission' }, { ...x, act: awayAct('Bash', { command: line }, WT) }).kind, 'refuse', line);
});

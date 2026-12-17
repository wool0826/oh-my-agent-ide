import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { alwaysAskHook, awayAct } from '../src/main/agents/permissions';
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

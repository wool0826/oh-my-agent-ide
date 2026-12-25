// The helper model calls that do not answer: the judgment while away, the "Remember this?" check and a memory tidy (T-0610).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { judgeDecision } from '../src/main/agents/awayJudge';
import { suggestFromDecision } from '../src/main/agents/memorySuggest';
import { proposeFileTidy } from '../src/main/memoryTidy';
import { store } from '../src/main/store';
import { ALLOW, type Decision } from '../src/shared/types';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-limits-'));
const home = path.join(tmp, 'home');
process.env.OMA_DATA_DIR = tmp;
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({
  home, language: 'en', claudeRules: false, claudeMemory: false,
  accounts: [{ id: 'acc', label: 'Test', kind: 'login', plan: 'team' }],
}));

type Ask = NonNullable<Parameters<typeof judgeDecision>[2]>;
/** A helper that gives `out`, or says nothing for ever. */
function helper(out?: unknown) {
  const calls: AbortController[] = [];
  const ask = (({ options }: { options: { abortController: AbortController } }) => {
    calls.push(options.abortController);
    return (async function* () {
      if (out === undefined) await new Promise(() => {});
      yield { type: 'result', subtype: 'success', structured_output: out };
    })();
  }) as unknown as Ask;
  return { ask, calls };
}
const decision = (over: Partial<Decision>) => ({
  id: 'd1', source: 'permission', title: 'Run a command', detail: null, code: 'npm test', options: [], answer: null,
  taskId: null, workerId: 'W-1', status: 'pending', ...over,
}) as unknown as Decision;
/** Ends once the check holds, or fails after 5 seconds. */
async function until(check: () => boolean, what: string) {
  for (const end = Date.now() + 5000; !check();) {
    if (Date.now() > end) assert.fail(`never came: ${what}`);
    await new Promise((r) => setImmediate(r));
  }
}

test('helperLimits: a judgment while away that does not come is stopped at the limit, and nothing is approved', async () => {
  const { ask, calls } = helper();
  assert.equal(await judgeDecision(decision({}), null, ask, 20), null);
  assert.deepEqual(calls.map((c) => c.signal.aborted), [true]);
});

test('helperLimits: a judgment in time counts as before', async () => {
  const { ask } = helper({ allow: true, reason: 'Needed.', user: false });
  assert.equal((await judgeDecision(decision({}), null, ask))?.answer, ALLOW);
});

test('helperLimits: a "Remember this?" check that does not answer is stopped at the limit, makes no card and does not block the next', async () => {
  const { ask, calls } = helper();
  const d = decision({ source: 'question', title: 'Which colour?', answer: 'Always red' });
  suggestFromDecision(d, ask, 20);
  await until(() => calls[0]?.signal.aborted, 'the first check stopped');
  await until(() => { if (calls.length < 2) suggestFromDecision(d, ask, 20); return calls.length === 2; }, 'a second check');
  await until(() => calls[1].signal.aborted, 'the second check stopped');
  assert.deepEqual(store.data.memorySuggestions, []);
});

test('helperLimits: a memory tidy that does not answer is stopped at the limit, says it failed and can be tried again', async () => {
  fs.mkdirSync(path.join(home, 'memory'), { recursive: true });
  const file = path.join(home, 'memory', 'preferences.md');
  const text = '# Preferences\n\n- Short reports. _(2026-12-01)_\n- Reports are short. _(2026-12-02)_\n';
  fs.writeFileSync(file, text);
  const { ask, calls } = helper();
  await assert.rejects(proposeFileTidy('preferences.md', ask, 20), /Tidy failed/);
  assert.deepEqual(calls.map((c) => c.signal.aborted), [true]);
  assert.equal(fs.readFileSync(file, 'utf8'), text);
  const again = helper({ text: '# Preferences\n\n- Short reports. _(2026-12-02)_\n' });
  assert.match((await proposeFileTidy('preferences.md', again.ask)).text, /Short reports/);
});

// A Worker's question while the helper model that checks it against the user's memory does not answer (T-0604).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { adviseOnQuestion } from '../src/main/agents/advisor';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-advisor-'));
process.env.OMA_DATA_DIR = tmp;
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({
  home: path.join(tmp, 'home'), language: 'en', claudeRules: false, claudeMemory: false,
  accounts: [{ id: 'acc', label: 'Test', kind: 'login', plan: 'team' }],
}));

type Ask = NonNullable<Parameters<typeof adviseOnQuestion>[2]>;
const input = { workerId: 'W-1', taskTitle: 'Pick a colour', question: 'Which colour?', options: ['Red', 'Blue'] };
/** A helper that says `messages`, or nothing for ever. */
function helper(messages: unknown[] | null) {
  const calls: { abortController?: AbortController }[] = [];
  const ask = (({ options }: { options: { abortController?: AbortController } }) => {
    calls.push(options);
    return (async function* () { if (!messages) await new Promise(() => {}); yield* messages!; })();
  }) as unknown as Ask;
  return { ask, calls };
}

test('advisor: a helper that does not answer is stopped at the limit, and the question goes to the user', async () => {
  const { ask, calls } = helper(null);
  assert.equal(await adviseOnQuestion(input, undefined, ask, 20), null);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].abortController?.signal.aborted, true);
});

test('advisor: stopping the Worker ends the wait for the helper', async () => {
  const stop = new AbortController();
  const { ask, calls } = helper(null);
  const wait = adviseOnQuestion(input, stop.signal, ask);
  stop.abort();
  assert.equal(await wait, null);
  assert.equal(calls[0].abortController?.signal.aborted, true);
});

test('advisor: an answer in time counts as before', async () => {
  const { ask } = helper([{ type: 'result', subtype: 'success', structured_output: { canAnswer: true, answer: 'Red', basis: 'It said so.' } }]);
  assert.deepEqual(await adviseOnQuestion(input, undefined, ask), { canAnswer: true, answer: 'Red', basis: 'It said so.' });
});

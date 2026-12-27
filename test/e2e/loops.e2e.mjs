// End-to-end flow for loops (T-0686): a loop saved in the state file goes round by itself, from the step's own turn
// to the tasks it makes, and ends at its limit. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import os from 'node:os';
import { flow } from './harness.mjs';

const NOW = new Date().toISOString();
const STEP = '@fake task - Look around\n@@fake result Looked around.';
const LOOP = JSON.stringify({
  version: 1, workers: [], counters: { task: 0, worker: 0 }, tasks: [],
  repos: [{ name: 'demo', url: 'https://github.com/o/demo', path: os.tmpdir(), description: '', defaultBranch: 'main', addedAt: NOW }],
  automations: [{
    id: 'loop-1', title: 'Look around', prompt: STEP, trigger: { kind: 'round' }, enabled: true, lastRunAt: null, nextRunAt: null, createdAt: NOW,
    loop: { repo: 'demo', steps: [STEP], limits: { rounds: 2 }, state: 'running', why: null, step: 0, turn: 'due', tries: 0, rounds: [{ n: 1, startedAt: NOW, endedAt: null }], cards: [] },
  }],
});

flow('a loop starts its next round when the tasks of the last one are over, and ends at its limit', { files: { 'data/state.json': LOOP } }, async (app) => {
  await app.until("window.ide.call('state').then((s) => s.loops[0]?.state === 'ended')", 'the loop over');
  const s = await app.state();
  const [l] = s.loops;
  assert.equal(l.why, 'rounds');
  assert.deepEqual(l.rounds.map((r) => r.tasks.length), [1, 1]);
  assert.deepEqual(s.tasks.map((t) => [t.loop?.round, t.status]).sort(), [[1, 'done'], [2, 'done']]);
  // Each round's message is in the chat once, and a loop is not one of the automations the user edits.
  assert.equal(s.chat.filter((c) => c.kind === 'user').length, 2);
  assert.deepEqual(s.automations, []);
});

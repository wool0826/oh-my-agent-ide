import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { shell } from '../src/main/shell';
import { store } from '../src/main/store';
import { autoSleep } from '../src/main/sleep';
import { updateBlockers } from '../src/main/snapshot';
import { mayApply } from '../src/shared/update';

// T-0606: what a restart into an update and the PC's sleep wait for, asked as the app asks it. Nothing restarts or sleeps.

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-hold-'));
process.env.OMA_DATA_DIR = tmp;
fs.mkdirSync(path.join(tmp, 'home'));
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({ home: path.join(tmp, 'home'), language: 'en', claudeRules: false, claudeMemory: false, shellProfile: false, accounts: [] }));

async function until(ok: () => boolean, what: string, ms = 20_000) {
  for (const t0 = Date.now(); !ok(); await new Promise((r) => setTimeout(r, 25))) if (Date.now() - t0 > ms) assert.fail(`not in ${ms} ms: ${what}`);
}

test('commands: a running after-merge script holds a restart into an update and the sleep, until it is over', async () => {
  store.load();
  const now = () => [mayApply('ready', updateBlockers()), autoSleep.reason()];
  assert.deepEqual(now(), [true, null]);
  const id = shell.run('node -e "setTimeout(() => {}, 60000)"', null, { script: 'deploy', merge: { repo: 'r', task: 'T-1', n: 1, limit: 5 } as any });
  const item = store.data.chat.find((c) => c.id === id)!;
  assert.equal(item.shell!.running, true);
  assert.deepEqual(now(), [false, 'command running']);
  // The window and the sleep look again when the state changes: by then it no longer holds them.
  let onChange: unknown[] = [];
  const seen = () => { if (!item.shell!.running) onChange = now(); };
  store.on('changed', seen);
  shell.stopAll();
  await until(() => onChange[0] === true, 'a change that says nothing holds them');
  store.off('changed', seen);
  assert.deepEqual(onChange, [true, null]);
});

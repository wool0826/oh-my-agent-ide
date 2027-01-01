// End-to-end flows: the processors the Workers and the merge queue's checks may use (T-0961).
// Each flow starts the built app on its own empty profile with fake agents. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { flow, waitFor } from './harness.mjs';

const PR = 'https://github.com/o/demo/pull/1';
/**
 * A program that wants every processor: three processes of its own, each of which says how many it may use, and once the flow
 * lets it uses all it gets for two seconds and says how much that was. It ends when the flow does.
 */
const GREEDY = `const fs = require('fs'), os = require('os'), cp = require('child_process'), path = require('path');
const [, me, dir, leaf] = process.argv;
if (!leaf) { for (let i = 0; i < 3; i++) cp.spawn(process.execPath, [me, dir, 'leaf'], { stdio: 'ignore' }); }
let used = null;
const has = (f) => fs.existsSync(path.join(dir, f));
const say = setInterval(() => {
  if (has('end') || !fs.existsSync(dir)) process.exit(0);
  if (!leaf) return;
  if (used === null && has('go')) {
    const from = process.cpuUsage(), at = Date.now();
    while (Date.now() - at < 2000);
    const u = process.cpuUsage(from);
    used = (u.user + u.system) / 1000 / (Date.now() - at);
  }
  const f = path.join(dir, process.pid + '.leaf');
  fs.writeFileSync(f + '.tmp', JSON.stringify({ cores: os.availableParallelism(), used }));
  try { fs.renameSync(f + '.tmp', f); } catch { /* read just now: the next time */ }
}, 100);
setTimeout(() => process.exit(1), 110000).unref();
`;
// A run kept to fewer itself (a Worker's, the merge queue's) cannot show more.
const WINDOWS = process.platform === 'win32' && os.availableParallelism() >= 3 && os.cpus().length <= 64;

flow('the CPU cores in Settings go from 1 to all of the computer, and the Workers\' checks follow them (T-0961)', {}, async (app) => {
  const all = os.cpus().length;
  const saved = (n) => app.until(`return (await window.ide.call('state')).settings.cpuCores === ${n};`, `${n} saved`);
  assert.equal((await app.state()).settings.cpuCores, Math.max(1, Math.floor(all / 2)));
  await app.click('[data-action="open-settings"]');
  await app.click('[data-action="pane"][data-id="workers"]');
  assert.deepEqual(await app.evaluate("const e = document.getElementById('set-cpu'); return [e.value, e.dataset.min, e.dataset.max, e.closest('.srow').previousElementSibling.querySelector('input').id, e.closest('.srow').querySelector('.lbl').textContent];"),
    [String(Math.max(1, Math.floor(all / 2))), '1', String(all), 'set-maxw', 'CPU cores for Workers']);
  if (all >= 4) {
    await app.click('[data-step="1"][data-for="set-cpu"]');
    await saved(Math.floor(all / 2) + 1);
  }
});

if (WINDOWS) flow('a Worker and the merge queue together use no more than the cores of the setting, a change reaches what runs, and the app keeps all (T-0961)', {
  repos: ['demo'], settings: { cpuCores: 2 }, env: { OMA_E2E_CPU: '1' }, gh: { prs: { [PR]: { state: 'OPEN', mergeable: 'MERGEABLE', reviewDecision: 'APPROVED', checks: [{ name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS' }], head: 'cpu-1' } } },
}, async (app) => {
  const dir = path.join(app.dir, 'greedy');
  fs.mkdirSync(dir);
  const script = path.join(app.dir, 'greedy.cjs');
  fs.writeFileSync(script, GREEDY);
  const leaves = () => fs.readdirSync(dir).filter((f) => f.endsWith('.leaf')).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
  try {
    const repo = path.join(app.dir, 'repos', 'demo'), wt = path.join(app.dir, 'wt-cpu');
    const pkg = JSON.stringify({ name: 'demo', scripts: { test: `node ${JSON.stringify(script)} ${JSON.stringify(dir)}` } });
    const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' }).trim();
    fs.writeFileSync(path.join(repo, 'package.json'), pkg);
    git(repo, 'worktree', 'add', '-q', '-b', 'cpu-1', wt, 'main');
    fs.writeFileSync(path.join(wt, 'package.json'), pkg);
    git(wt, 'add', '-A');
    git(wt, 'commit', '-q', '-m', 'Use every processor');
    await app.ghPr(PR, { headOid: git(wt, 'rev-parse', 'HEAD') });
    await app.say(`@fake task demo Change 1\n@@fake write file1.txt 1\n@@fake commit Change 1\n@@fake pr ${PR}\n@@fake result Changed 1.`);
    await app.until("return (await window.ide.call('state')).tasks.some((x) => x.status === 'pr_open')", 'the PR open');
    await app.evaluate(`return await window.ide.call('e2e:workerRun', ${JSON.stringify([script, dir])});`);
    await app.until("await window.ide.call('pr:check'); const s = await window.ide.call('state'); await window.ide.call('mq:add', [s.tasks[0].id]); await window.ide.call('mq:run'); return (await window.ide.call('state')).mergeQueue.some((e) => !e.left);", 'the PR in line');
    await waitFor(() => leaves().length === 6 && leaves().every((l) => l.cores === 2), 'the six processes of both on two processors');
    fs.writeFileSync(path.join(dir, 'go'), '');
    await waitFor(() => leaves().every((l) => l.used !== null), 'the processors used');
    const used = leaves().reduce((n, l) => n + l.used, 0);
    console.log(`      six busy processes used ${used.toFixed(2)} processors`);
    assert.ok(used < 2.4, `used ${used}`);
    const mask = (pid) => BigInt(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-Process -Id ${pid}).ProcessorAffinity.ToInt64()`], { encoding: 'utf8', windowsHide: true }).trim());
    const main = JSON.parse(fs.readFileSync(path.join(app.home, 'data', 'running.json'), 'utf8')).pid;
    assert.equal(mask(main), mask(process.pid), 'the app is not limited');
    await app.evaluate("await window.ide.call('settings:save', { cpuCores: 1 }); return 1;");
    await waitFor(() => leaves().every((l) => l.cores === 1), 'the running processes on one processor');
    await app.evaluate("await window.ide.call('settings:save', { cpuCores: 3 }); return 1;");
    await waitFor(() => leaves().every((l) => l.cores === 3), 'and on three');
  } finally { fs.writeFileSync(path.join(dir, 'end'), ''); }
});

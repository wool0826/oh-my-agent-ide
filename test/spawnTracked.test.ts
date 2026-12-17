import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-spawn-'));
process.env.OMA_DATA_DIR = tmp;
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({ home: path.join(tmp, 'home'), language: 'en' }));
const { spawnTracked } = await import('../src/main/agents/spawnTracked');

test('spawnTracked: the process is told under its owner until it exits, and its error output is passed on', async () => {
  const told: string[] = [];
  const track = { track: (pid: number | undefined, owner: string) => told.push(`+${owner}:${pid ? 'pid' : '-'}`), untrack: (pid: number | undefined) => told.push(`-${pid ? 'pid' : '-'}`) };
  let err = '';
  const spawnIt = spawnTracked('W-07', (d) => { err += d; }, track as never);
  const child = spawnIt({ command: process.execPath, args: ['-e', 'process.stderr.write("oops"); process.stdin.on("data", (d) => { process.stdout.write(d); process.exit(0); })'], cwd: tmp, env: { ...process.env }, signal: new AbortController().signal });
  const out = new Promise<string>((resolve) => child.stdout.once('data', (d: Buffer) => resolve(String(d))));
  child.stdin.write('hi');
  assert.equal(await out, 'hi');
  await new Promise<void>((resolve) => (child as unknown as NodeJS.EventEmitter).once('close', () => resolve()));
  assert.deepEqual(told, ['+W-07:pid', '-pid']);
  assert.equal(err, 'oops');
});

test('spawnTracked: the SDK abort signal ends the process and lets its record go', async () => {
  const told: string[] = [];
  const track = { track: (_pid: number | undefined, owner: string) => told.push(`+${owner}`), untrack: () => told.push('-') };
  const ac = new AbortController();
  const child = spawnTracked('Dispatcher', () => {}, track as never)({ command: process.execPath, args: ['-e', 'setInterval(() => {}, 1000)'], cwd: tmp, env: { ...process.env }, signal: ac.signal });
  // The SDK listens for the abort's error itself; this test stands in for it.
  (child as unknown as NodeJS.EventEmitter).on('error', () => {});
  const ended = new Promise<void>((resolve) => (child as unknown as NodeJS.EventEmitter).once('exit', () => resolve()));
  ac.abort();
  await ended;
  assert.deepEqual(told, ['+Dispatcher', '-']);
});

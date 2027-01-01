import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import os from 'node:os';
import { bindLine, cargoThreads, checkLimit, clampCores, coresMask, cpuEnv, defaultCores } from '../src/shared/cpuLimit';

test('cpuLimit: a new install gives half of the processors, and a value stays between 1 and all of them', () => {
  assert.deepEqual([16, 7, 1].map(defaultCores), [8, 3, 1]);
  assert.deepEqual([0, 1, 4.4, '6', 99, null, 'x', undefined].map((v) => clampCores(v, 16)), [1, 1, 4, 6, 16, 8, 8, 8]);
});

test('cpuLimit: the mask has the last processors', () => {
  assert.equal(coresMask(8, 16), 0xff00n);
  assert.equal(coresMask(1, 4), 0b1000n);
  assert.equal(coresMask(16, 16), 0xffffn);
  assert.equal(coresMask(64, 64), (1n << 64n) - 1n);
  assert.equal(coresMask(8, 128), null);
});

test('cpuLimit: the tools are told the number, and a smaller one of the user or the repository stays', () => {
  const given = cpuEnv(8, 16, { CARGO_BUILD_JOBS: '4', RUST_TEST_THREADS: '12', OMP_NUM_THREADS: 'x' }, { CARGO_BUILD_JOBS: '2', RAYON_NUM_THREADS: '3', CMAKE_BUILD_PARALLEL_LEVEL: '32' });
  assert.deepEqual(given, { RUST_TEST_THREADS: '8', RAYON_NUM_THREADS: '3', OMP_NUM_THREADS: '8', CMAKE_BUILD_PARALLEL_LEVEL: '8', VITEST_MAX_WORKERS: '8' });
  assert.equal(cpuEnv(8, 16, { CARGO_BUILD_JOBS: '-2' }).CARGO_BUILD_JOBS, '8');
  assert.equal(cpuEnv(8, 16, { CARGO_BUILD_JOBS: '-12' }).CARGO_BUILD_JOBS, undefined);
  assert.deepEqual(cpuEnv(16, 16, {}), {});
});

test('cpuLimit: cargo\'s configuration gives the jobs and the variables it sets', () => {
  assert.deepEqual(cargoThreads('[build]\njobs = 4 # of 16\n[env]\nRUST_TEST_THREADS = "2"\nOMP_NUM_THREADS = { value = "3", force = true }\nOTHER = "9"\n[profile.dev]\njobs = 7'), { CARGO_BUILD_JOBS: '4', RUST_TEST_THREADS: '2', OMP_NUM_THREADS: '3' });
  assert.deepEqual(cargoThreads('build.jobs = 5\njobs = 7'), { CARGO_BUILD_JOBS: '5' });
});

test('cpuLimit: a check gets longer with fewer processors, four times as long at most', () => {
  assert.deepEqual([16, 8, 4, 1].map((n) => checkLimit(1000, n, 16)), [1000, 2000, 4000, 4000]);
});

test('cpuLimit: Windows puts a process on the mask, leaves a narrower choice of its own, and not a mask given before', { skip: process.platform !== 'win32' || os.cpus().length < 4 || os.cpus().length > 64 }, () => {
  const all = os.cpus().length;
  const p = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true });
  const at = `[Diagnostics.Process]::GetProcessById(${p.pid}).ProcessorAffinity.ToInt64()`;
  const four = coresMask(4, all)!, two = coresMask(2, all)!, one = coresMask(1, all)!;
  const bind = (mask: bigint, before: bigint[], start = 0) => bindLine([{ pid: 999_999_996, start: 0 }, { pid: p.pid!, start }], mask, before);
  try {
    const lines = [
      bind(four, [four], 5), at, // another program's start: not touched
      bind(four, [four]), at, // the limit
      `[Diagnostics.Process]::GetProcessById(${p.pid}).ProcessorAffinity=[IntPtr][long]'${one}'`, bind(four, [four]), at, // its own choice stays
      bind(one, [four, one]), bind(two, [four, one, two]), at, // a higher setting: what had the earlier number gets it
    ];
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '-'], { input: `${lines.join('\n')}\n`, encoding: 'utf8', windowsHide: true });
    const [untouched, limited, own, raised] = out.trim().split(/\s+/).map(BigInt);
    assert.notEqual(untouched, four);
    assert.deepEqual([limited, own, raised], [four, one, two]);
  } finally { p.kill(); }
});

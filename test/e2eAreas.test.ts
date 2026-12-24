import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
// @ts-expect-error -- a plain script of the e2e runner, no types
import { AREAS, SMOKE, affected } from './e2e/areas.mjs';

const ALL = fs.readdirSync(path.join(process.cwd(), 'test', 'e2e')).filter((f) => f.endsWith('.e2e.mjs') && f !== 'visual.e2e.mjs').map((f) => f.slice(0, -'.e2e.mjs'.length)).sort();
const files = (changed: string[]) => affected(changed, ALL).files as string[];

test('e2e areas: every e2e file has its area, and every area its file', () => {
  assert.deepEqual(Object.keys(AREAS).sort(), ALL);
  for (const s of SMOKE) assert.ok(ALL.includes(s), s);
});

test('e2e areas: app code runs the files of its area and the smoke files', () => {
  assert.deepEqual(files(['src/shared/mergeHold.ts', 'test/mergeHold.test.ts']), ['crash', 'mergeQueue', 'realuse', 'storage']);
  assert.deepEqual(files(['src/main/visualCheck.ts']), ['crash', 'mergeQueue', 'realuse', 'storage']);
  assert.deepEqual(files(['src\\renderer\\ui\\voiceSettings.ts']), ['crash', 'realuse', 'settings', 'storage', 'voice']);
  assert.deepEqual(files(['src/main/remote/bridge.ts', 'src/shared/tgAttach.ts']), ['crash', 'realuse', 'storage', 'telegram']);
  assert.ok(files(['src/main/agents/workers/results.ts']).includes('workers'));
  assert.ok(files(['src/shared/i18n/repos.ts']).includes('prs') && files(['src/shared/i18n/repos.ts']).includes('mergeQueue'));
});

test('e2e areas: app code no area names still runs the smoke files', () => {
  assert.deepEqual(files(['src/shared/types.ts']), ['crash', 'realuse', 'storage']);
  assert.deepEqual(files(['src/shared/linkify.ts', 'docs/x.md']), ['crash', 'realuse', 'storage']);
});

test('e2e areas: a stylesheet runs the flows that measure the layout', () => {
  const got = files(['src/renderer/styles.css']);
  for (const n of ['access', 'layout', 'popups', ...SMOKE]) assert.ok(got.includes(n), n);
});

test('e2e areas: a changed e2e file runs itself; the screen comparison is the screen check\'s', () => {
  assert.deepEqual(files(['test/e2e/chat.e2e.mjs']), ['chat']);
  assert.deepEqual(files(['test/e2e/visual.e2e.mjs', 'test/e2e/visual/chat-dark.png']), []);
});

test('e2e areas: docs, unit tests and scripts run nothing', () => {
  assert.deepEqual(affected(['docs/decisions/T-1.md', 'test/mergeQueue.test.ts', 'CLAUDE.md', 'scripts/lint.mjs', 'resources/plugin/skills/a/SKILL.md'], ALL), { all: false, files: [] });
  assert.deepEqual(affected([], ALL), { all: false, files: [] });
});

test('e2e areas: the runner, the build and the installed packages run everything', () => {
  for (const f of ['test/e2e/harness.mjs', 'test/e2e/run.mjs', 'test/e2e/gh-stub.mjs', 'build.mjs', 'package.json', 'package-lock.json', 'src/main/paths.ts', 'src/main/ipc/handle.ts', 'test/e2e/png.mjs', 'test/reporter.mjs', 'src/preload/index.ts']) {
    assert.deepEqual(affected([f, 'docs/x.md'], ALL), { all: true, files: ALL }, f);
  }
});

test('e2e areas: the main wiring, an e2e hook and the fake agent\'s script run the smoke files, not everything', () => {
  assert.deepEqual(files(['src/main/index.ts', 'src/main/ipc/e2e.ts', 'src/shared/fakeScript.ts']), ['crash', 'realuse', 'storage']);
  assert.deepEqual(files(['src/main/ipc/e2e.ts', 'test/e2e/voice.e2e.mjs']), ['crash', 'realuse', 'storage', 'voice']);
});

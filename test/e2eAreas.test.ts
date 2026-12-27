import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
// @ts-expect-error -- a plain script of the e2e runner, no types
import { ACTIONS, AREAS, SHEETS, SMOKE, WINDOW, affected } from './e2e/areas.mjs';
import { styleFiles } from '../scripts/stylesheet.mjs';

const ALL = fs.readdirSync(path.join(process.cwd(), 'test', 'e2e')).filter((f) => f.endsWith('.e2e.mjs') && f !== 'visual.e2e.mjs').map((f) => f.slice(0, -'.e2e.mjs'.length)).sort();
const files = (changed: string[]) => affected(changed, ALL).files as string[];

test('e2e areas: every e2e file has its area, and every area its file', () => {
  assert.deepEqual(Object.keys(AREAS).sort(), ALL);
  for (const s of SMOKE) assert.ok(ALL.includes(s), s);
});

test('e2e areas: app code runs the files of its area and the smoke files', () => {
  assert.deepEqual(files(['src/shared/mergeHold.ts', 'test/mergeHold.test.ts']), ['crash', 'mergeQueue', 'realuse', 'storage']);
  assert.deepEqual(files(['src/main/visualCheck.ts']), ['crash', 'mergeQueue', 'realuse', 'storage']);
  assert.deepEqual(files(['src\\renderer\\ui\\voiceSettings.ts']), ['crash', 'lostInput', 'realuse', 'settings', 'storage', 'voice']);
  assert.deepEqual(files(['src/main/remote/bridge.ts', 'src/shared/tgAttach.ts']), ['crash', 'realuse', 'storage', 'telegram']);
  assert.ok(files(['src/main/agents/workers/results.ts']).includes('workers'));
  assert.ok(files(['src/shared/i18n/repos.ts']).includes('prs') && files(['src/shared/i18n/repos.ts']).includes('mergeQueue'));
});

test('e2e areas: a role file of the Dispatcher runs what dispatcher.ts runs, and its own area', () => {
  const dir = path.join(process.cwd(), 'src', 'main', 'agents', 'dispatcher');
  const roles = fs.readdirSync(dir).filter((f) => f.endsWith('.ts'));
  assert.ok(roles.length >= 7, 'the role files are read');
  const whole = files(['src/main/agents/dispatcher.ts']);
  for (const f of roles) for (const name of whole) assert.ok(files([`src/main/agents/dispatcher/${f}`]).includes(name), `${f}: ${name}`);
  assert.ok(files(['src/main/agents/dispatcher/cards.ts']).includes('decisions'));
  assert.ok(files(['src/main/agents/dispatcher/tasks.ts']).includes('workers'));
  assert.ok(files(['src/main/agents/board/list.ts']).includes('board'));
});

test('e2e areas: app code no area names still runs the smoke files', () => {
  assert.deepEqual(files(['src/shared/types.ts']), ['crash', 'realuse', 'storage']);
  assert.deepEqual(files(['src/shared/linkify.ts', 'docs/x.md']), ['crash', 'realuse', 'storage']);
});

test('e2e areas: a stylesheet runs the flows that measure the layout', () => {
  for (const f of ['src/renderer/styles/base.css', 'src/renderer/styles/index.css', 'src/renderer/tokens.css', 'src/renderer/styles/board.css']) {
    const got = files([f]);
    for (const n of ['access', 'layout', 'popups', ...SMOKE]) assert.ok(got.includes(n), `${f}: ${n}`);
  }
  assert.deepEqual(files(['src/renderer/styles/controls.css']), ['access', 'crash', 'layout', 'popups', 'realuse', 'storage']);
});

test("e2e areas: an area's sheet also runs the files of its screens (T-0586)", () => {
  assert.deepEqual(files(['src/renderer/styles/board.css']), ['access', 'board', 'crash', 'layout', 'popups', 'realuse', 'storage']);
  assert.deepEqual(files(['src' + String.fromCharCode(92) + 'renderer' + String.fromCharCode(92) + 'styles' + String.fromCharCode(92) + 'voice.css']), ['access', 'crash', 'layout', 'popups', 'realuse', 'storage', 'voice']);
  for (const n of ['chat', 'events', 'marks']) assert.ok(files(['src/renderer/styles/chat.css']).includes(n), n);
  assert.ok(!files(['src/renderer/styles/chat.css']).includes('board'));
});

test('e2e areas: every sheet named is a file of the stylesheet, and its e2e files exist (T-0586)', () => {
  const sheets = styleFiles().map((f) => f.slice(0, -'.css'.length));
  for (const [sheet, list] of Object.entries(SHEETS as Record<string, string[]>)) {
    assert.ok(sheets.includes(sheet), sheet);
    for (const n of list) assert.ok(ALL.includes(n), `${sheet}: ${n}`);
  }
  // The sheets left to the three that measure every view: said here, so a new file is a choice, not an oversight.
  assert.deepEqual(sheets.filter((s) => !Object.hasOwn(SHEETS, s)).sort(), ['base', 'controls', 'layout', 'motion', 'popups', 'tip']);
});

test("e2e areas: a module of the window's actions runs the files of its views (T-0587)", () => {
  assert.deepEqual(files(['src/renderer/actions/today.ts']), ['crash', 'realuse', 'render', 'storage', 'today']);
  assert.deepEqual(files(['src/renderer/actions/decisions.ts']), ['crash', 'decisions', 'inbox', 'opinion', 'realuse', 'render', 'storage']);
  for (const n of ['afterMerge', 'mergeQueue', 'prs', 'render']) assert.ok(files(['src/renderer/actions/repos.ts']).includes(n), n);
  assert.ok(!files(['src/renderer/actions/today.ts']).includes('chat'));
  // The start-up and the window-wide modules: the draw check and what they hold.
  assert.deepEqual(files(['src/renderer/app.ts']), ['crash', 'realuse', 'render', 'storage']);
  assert.deepEqual(files(['src/renderer/ui/keys.ts']), ['access', 'crash', 'layout', 'popups', 'realuse', 'render', 'search', 'storage']);
  // A file of the same name elsewhere is not the window's.
  assert.ok(!files(['src/main/keys.ts']).includes('render'));
});

test('e2e areas: every action and window module named is a file, and its e2e files exist (T-0587)', () => {
  const dir = (sub: string) => fs.readdirSync(path.join(process.cwd(), 'src', 'renderer', sub)).filter((f) => f.endsWith('.ts')).map((f) => f.slice(0, -'.ts'.length)).sort();
  // Every action module has its views: a new one is added to the map with it.
  assert.deepEqual(Object.keys(ACTIONS as Record<string, string[]>).sort(), dir('actions'));
  for (const name of Object.keys(WINDOW as Record<string, string[]>)) assert.ok(dir('ui').includes(name), name);
  for (const [name, list] of [...Object.entries(ACTIONS as Record<string, string[]>), ...Object.entries(WINDOW as Record<string, string[]>)]) {
    for (const n of list) assert.ok(ALL.includes(n), `${name}: ${n}`);
  }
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
  for (const f of ['test/e2e/harness.mjs', 'test/e2e/run.mjs', 'test/e2e/gh-stub.mjs', 'build.mjs', 'scripts/stylesheet.mjs', 'package.json', 'package-lock.json', 'src/main/paths.ts', 'src/main/ipc/handle.ts', 'test/e2e/png.mjs', 'test/reporter.mjs', 'src/preload/index.ts']) {
    assert.deepEqual(affected([f, 'docs/x.md'], ALL), { all: true, files: ALL }, f);
  }
});

test('e2e areas: the main wiring, an e2e hook and the fake agent\'s script run the smoke files, not everything', () => {
  assert.deepEqual(files(['src/main/index.ts', 'src/main/ipc/e2e.ts', 'src/shared/fakeScript.ts']), ['crash', 'realuse', 'storage']);
  assert.deepEqual(files(['src/main/ipc/e2e.ts', 'test/e2e/voice.e2e.mjs']), ['crash', 'realuse', 'storage', 'voice']);
});

test('e2e areas: the mapping itself and the scripts no flow runs through run nothing (T-0699)', () => {
  assert.deepEqual(affected(['test/e2e/areas.mjs', 'test/e2e/readme-shots.mjs', 'test/e2e/shard.mjs', 'test/e2eAreas.test.ts'], ALL), { all: false, files: [] });
  // A new e2e file with its line in the mapping runs itself, not every file.
  assert.deepEqual(files(['test/e2e/areas.mjs', 'test/e2e/loops.e2e.mjs', 'src/shared/loops.ts']), ['crash', 'loops', 'realuse', 'storage']);
  // Beside a helper every flow runs through, everything still runs.
  assert.equal(affected(['test/e2e/areas.mjs', 'test/e2e/harness.mjs'], ALL).all, true);
});

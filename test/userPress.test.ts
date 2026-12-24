// What only the user may do (main/userPress.ts): a press is known by identity, and only the window's IPC makes one.
// The second half reads the source: nothing but ipc/handle.ts mints a press, and the after-merge setting is changed
// from ipc/repos.ts alone, so no board tool, Worker, automation, bot, Telegram message or away mode reaches it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isUserPress, mintPress, needPress } from '../src/main/userPress';

test('user press: only one that was minted counts, not a look-alike or a copy', () => {
  const p = mintPress();
  assert.equal(isUserPress(p), true);
  needPress(p);
  for (const x of [undefined, null, 1, 'press', {}, { at: p.at }, { ...p }, structuredClone(p), JSON.parse(JSON.stringify(p))]) {
    assert.equal(isUserPress(x), false);
    assert.throws(() => needPress(x), /Only the user/);
  }
});

const src = path.resolve('src');
function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : /\.(ts|mjs)$/.test(e.name) ? [path.join(dir, e.name)] : []));
}
const naming = (re: RegExp) => files(src).filter((f) => re.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(src, f).replace(/\\/g, '/')).sort();

test('user press: only the window\'s IPC mints one', () => {
  assert.deepEqual(naming(/\bmintPress\b/), ['main/ipc/handle.ts', 'main/userPress.ts']);
  for (const f of naming(/\bhandleUser\(/)) assert.match(f, /^main\/ipc\//);
});

test('user press: the after-merge setting is changed from the window\'s channels alone', () => {
  assert.deepEqual(naming(/\bafterMerge\s*\.\s*(approve|resume|setLimit|off)\s*\(/), ['main/ipc/repos.ts']);
  // Nothing writes the record but main/afterMerge.ts.
  assert.deepEqual(naming(/\.afterMerge\s*(\[[^\]]*\]\s*)?=[^=]/), ['main/afterMerge.ts']);
  const repos = fs.readFileSync(path.join(src, 'main/ipc/repos.ts'), 'utf8');
  for (const ch of ['approve', 'resume', 'limit', 'off']) assert.match(repos, new RegExp(`handleUser\\('afterMerge:${ch}'`));
});

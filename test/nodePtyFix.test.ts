import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fixHelperPath, HELPER_LINES } from '../scripts/node-pty-fix.mjs';

// What node-pty 1.1.0's lib/unixTerminal.js has around its helper path, as shipped in 0.9.0.
const SHIPPED = [
  "var native = utils_1.loadNativeModule('pty');",
  'var pty = native.module;',
  "var helperPath = native.dir + '/spawn-helper';",
  'helperPath = path.resolve(__dirname, helperPath);',
  ...HELPER_LINES.map(([from]) => from),
  'var DEFAULT_FILE = \'sh\';',
].join('\n');

/** The helper path node-pty works out from the folder it is loaded from, with the module's lines as they are. */
function helperFrom(src: string, lib: string) {
  const native = { dir: '../prebuilds/darwin-arm64/' };
  const body = src.split('\n').filter((l) => l.startsWith('helperPath') || l.startsWith('var helperPath')).join('\n');
  return new Function('native', 'path', '__dirname', `${body}\nreturn helperPath;`)(native, path.posix, lib) as string;
}

const res = '/Applications/Oh My Agent IDE.app/Contents/Resources';

test('node-pty fix: loaded from app.asar.unpacked, as the PTY host loads it, the shipped lines doubled ".unpacked" and the fixed ones do not', () => {
  const lib = `${res}/app.asar.unpacked/node_modules/node-pty/lib`;
  assert.equal(helperFrom(SHIPPED, lib), `${res}/app.asar.unpacked.unpacked/node_modules/node-pty/prebuilds/darwin-arm64/spawn-helper`);
  const { text, state } = fixHelperPath(SHIPPED);
  assert.equal(state, 'fixed');
  assert.equal(helperFrom(text, lib), `${res}/app.asar.unpacked/node_modules/node-pty/prebuilds/darwin-arm64/spawn-helper`);
});

test('node-pty fix: loaded from inside the asar, or from node_modules in development, the path is what node-pty meant', () => {
  const { text } = fixHelperPath(SHIPPED);
  assert.equal(helperFrom(text, `${res}/app.asar/node_modules/node-pty/lib`), `${res}/app.asar.unpacked/node_modules/node-pty/prebuilds/darwin-arm64/spawn-helper`);
  assert.equal(helperFrom(text, `${res}/node_modules.asar/node-pty/lib`), `${res}/node_modules.asar.unpacked/node-pty/prebuilds/darwin-arm64/spawn-helper`);
  assert.equal(helperFrom(text, '/Users/me/oma/node_modules/node-pty/lib'), '/Users/me/oma/node_modules/node-pty/prebuilds/darwin-arm64/spawn-helper');
});

test('node-pty fix: a second install changes nothing, and other lines are left as they were', () => {
  const once = fixHelperPath(SHIPPED).text;
  assert.deepEqual(fixHelperPath(once), { text: once, state: 'done' });
  assert.deepEqual(once.split('\n').filter((l) => !l.startsWith('helperPath = helperPath')), SHIPPED.split('\n').filter((l) => !l.startsWith('helperPath = helperPath')));
});

test('node-pty fix: lines it does not know (another node-pty) are reported, not changed', () => {
  const other = SHIPPED.replace(HELPER_LINES[0][0], "helperPath = resolveHelper(helperPath);");
  assert.deepEqual(fixHelperPath(other), { text: other, state: 'unknown' });
  assert.equal(fixHelperPath('module.exports = {};').state, 'unknown');
});

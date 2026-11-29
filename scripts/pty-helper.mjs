// postinstall: node-pty's macOS spawn-helper, which every shell of the side terminal starts through.
// - node-pty 1.1.0 ships it without the execute bit, and a shell then fails to start with "posix_spawnp failed" (in
//   development and in the packaged app alike). Gives it back. Nothing to do on Windows.
// - Its path in the packaged app (scripts/node-pty-fix.mjs, T-0210), fixed on every system, since the macOS app is
//   packaged from this node_modules.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixHelperPath } from './node-pty-fix.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = path.join(root, 'node_modules', 'node-pty');
const pre = path.join(pkg, 'prebuilds');
if (process.platform !== 'win32' && fs.existsSync(pre)) {
  for (const dir of fs.readdirSync(pre)) {
    for (const f of [path.join(pre, dir, 'spawn-helper'), path.join(pkg, 'build', 'Release', 'spawn-helper')]) {
      if (fs.existsSync(f)) fs.chmodSync(f, 0o755);
    }
  }
}

const unix = path.join(pkg, 'lib', 'unixTerminal.js');
if (fs.existsSync(unix)) {
  const { text, state } = fixHelperPath(fs.readFileSync(unix, 'utf8'));
  // Another node-pty version: the packaged app's terminal may not start on macOS. scripts/check-pack.mjs fails then.
  if (state === 'unknown') throw new Error(`${unix}: the spawn-helper path lines are not the known ones; check scripts/node-pty-fix.mjs against this node-pty version.`);
  if (state === 'fixed') fs.writeFileSync(unix, text);
}

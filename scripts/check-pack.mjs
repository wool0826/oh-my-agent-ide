// After electron-builder (release build, or `npm run dist` here): the terminal's native parts are in the packaged app, outside
// the asar, where node-pty and the PTY host (main/ptyHost.ts) load them, the macOS helper can run, and a real shell
// starts from that layout and prints what it ran (T-0210); voice input's engine (whisper.cpp's server and its DLLs) is
// in resources/whisper and starts from there (T-0213). `node scripts/check-pack.mjs [release dir]`.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixHelperPath } from './node-pty-fix.mjs';
import { packagedApps } from './packaged.mjs';
import { engineBin, engineProblems } from './whisper-files.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const release = path.resolve(process.argv[2] ?? path.join(root, 'release'));
const asar = createRequire(import.meta.url)('@electron/asar');
const mac = process.platform === 'darwin';
const win = process.platform === 'win32';
const apps = packagedApps(release);
if (!apps.some((a) => a.arch === process.arch)) throw new Error(`no unpacked ${process.arch} app in ${release}`);
/**
 * node-pty as the PTY host loads it (from app.asar.unpacked), run by the app's own Electron as Node: a shell in a
 * pseudo terminal that works out `1+2`, so the line it was given never matches what it prints. Null when it printed
 * hello-3, else what went wrong (a spawn error such as "posix_spawnp failed.", or what it printed).
 */
function spawnSmoke(exe, pty) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-pack-'));
  const script = path.join(dir, 'smoke.cjs');
  fs.writeFileSync(script, `
const pty = require(process.argv[2]);
const win = process.platform === 'win32';
const p = win
  ? pty.spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "Write-Output ('hello-' + (1+2))"], { cols: 80, rows: 24, cwd: process.cwd(), env: process.env, useConpty: true })
  : pty.spawn('/bin/sh', ['-c', 'echo hello-$((1+2))'], { name: 'xterm-256color', cols: 80, rows: 24, cwd: process.cwd(), env: process.env });
let out = '';
p.onData((d) => { out += d; if (out.includes('hello-3')) { console.log('printed hello-3'); process.exit(0); } });
p.onExit(({ exitCode }) => setTimeout(() => { console.log('ended with ' + exitCode + ' after printing ' + JSON.stringify(out.slice(-300))); process.exit(1); }, 500));
setTimeout(() => { console.log('no hello-3 within 20 s: ' + JSON.stringify(out.slice(-300))); process.exit(1); }, 20000);
`);
  const r = spawnSync(exe, [script, pty], { cwd: os.tmpdir(), env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8', timeout: 40_000 });
  fs.rmSync(dir, { recursive: true, force: true });
  const said = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim();
  return r.status === 0 && said.includes('printed hello-3') ? null : `${r.error?.message ?? `exit ${r.status}`}: ${said.slice(-1200)}`;
}

let failed = 0;
for (const { res, exe, arch } of apps) {
  // Only an app this machine runs can start a shell here; the release build only the runner's own.
  if (arch !== process.arch) { console.log(`${res}: skipped (${arch} app on a ${process.arch} machine)`); continue; }
  let bad = 0;
  const unpacked = path.join(res, 'app.asar.unpacked');
  const pty = path.join(unpacked, 'node_modules', 'node-pty');
  const pre = path.join(pty, 'prebuilds', `${process.platform}-${arch}`);
  const need = [path.join(unpacked, 'dist', 'ptyHost.cjs'), path.join(pty, 'lib', 'index.js'), path.join(pre, 'pty.node')];
  if (win) need.push(path.join(pre, 'conpty.node'), path.join(pre, 'conpty', 'OpenConsole.exe'), path.join(pre, 'conpty', 'conpty.dll'), path.join(pty, 'lib', 'worker', 'conoutSocketWorker.js'));
  for (const f of need) if (!fs.existsSync(f)) { console.error(`missing: ${f}`); bad++; }
  if (mac) {
    const helper = path.join(pre, 'spawn-helper');
    if (!fs.existsSync(helper) || !(fs.statSync(helper).mode & 0o111)) { console.error(`not executable: ${helper}`); bad++; }
  }
  // Nothing of node-pty or the PTY host may be packed into the asar: a native file or a helper there cannot be run.
  const archive = path.join(res, 'app.asar');
  const packed = asar.listPackage(archive, { isPack: false })
    .filter((f) => /^[\\/](node_modules[\\/]node-pty[\\/]|dist[\\/]ptyHost\.cjs$)/.test(f))
    .filter((f) => { const e = asar.statFile(archive, f.slice(1)); return !('files' in e) && !e.unpacked; });
  if (packed.length) { console.error(`inside the asar: ${packed.slice(0, 10).join(', ')}${packed.length > 10 ? ', …' : ''}`); bad++; }
  // The helper path fix (scripts/pty-helper.mjs): without it no shell starts on macOS.
  const unix = path.join(pty, 'lib', 'unixTerminal.js');
  if (!fs.existsSync(unix) || fixHelperPath(fs.readFileSync(unix, 'utf8')).state !== 'done') { console.error(`spawn-helper path not fixed: ${unix}`); bad++; }
  const pdb = fs.readdirSync(pty, { recursive: true }).filter((f) => String(f).endsWith('.pdb'));
  if (pdb.length) { console.error(`debug symbols packed: ${pdb.join(', ')}`); bad++; }
  // Voice input's engine: every file in place, and the program runs from there (a missing DLL ends it at once).
  const eng = path.join(res, 'whisper');
  const lack = engineProblems(eng, process.platform);
  for (const m of lack) { console.error(m); bad++; }
  if (!lack.length) {
    const r = spawnSync(path.join(eng, engineBin(process.platform)), ['--help'], { cwd: eng, encoding: 'utf8', timeout: 30_000 });
    if (r.status !== 0) { console.error(`the packaged whisper-server does not start: ${r.error?.message ?? `exit ${r.status ?? r.signal}`} ${(r.stderr ?? '').trim().slice(-600)}`); bad++; }
  }
  if (!bad) {
    const why = spawnSmoke(exe, pty);
    if (why) { console.error(`no shell from the packaged node-pty: ${why}`); bad++; }
  }
  console.log(`${res}: ${bad ? 'not ok' : 'ok'}`);
  failed += bad;
}
process.exit(failed ? 1 : 0);

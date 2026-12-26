// A main build for an update (T-0491, rules in shared/selfBuild.ts): the latest main in a clone of the app's own under
// <home>/self-build (never the user's checkout), packaged with a version that grows with main, then served to the
// updater from this computer only. A build that fails leaves the installed app as it is.

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { runLine } from './cmdLine';
import { paths } from './paths';
import { log } from './log';
import { run } from './util';
import { lockContent } from '../shared/lockfile';
import { REPO_GIT, mainVersion } from '../shared/update';
import { BUILD_MAX_MS, BUILD_STEPS, buildProblem, builderArgs, extraInstallers, feedFrom, needsInstall, served, type BuildStep, type Feed } from '../shared/selfBuild';

export const buildRoot = () => path.join(paths().home, 'self-build');
export const buildLog = () => path.join(buildRoot(), 'build.log');
const srcDir = () => path.join(buildRoot(), 'src');
const releaseDir = () => path.join(srcDir(), 'release');
const lockStamp = () => path.join(buildRoot(), 'lock.sha256');

export type BuildResult = { ok: true; version: string; sha: string; feed: Feed; dir: string } | { ok: false; step: number; error: string };

let aborter: AbortController | null = null;

/** Stops a build that is running (the app is quitting). */
export function stopBuild() { aborter?.abort(); }

/**
 * Builds the latest main: clone (once) → fetch and reset to origin/main → `npm ci` when package-lock.json changed →
 * `npm run dist:win` with the version stamped → check latest.yml. `onStep` gets each step (1-based of BUILD_STEPS).
 */
export async function buildMain(running: string, onStep: (step: number) => void): Promise<BuildResult> {
  fs.mkdirSync(buildRoot(), { recursive: true });
  const logFd = fs.openSync(buildLog(), 'w');
  const write = (s: string) => { try { fs.writeSync(logFd, s); } catch { /* the log is a help, not the build */ } };
  aborter = new AbortController();
  const signal = aborter.signal;
  const started = Date.now();
  const left = () => Math.max(60_000, BUILD_MAX_MS - (Date.now() - started));
  let step = 0;
  const enter = (s: BuildStep) => { step = BUILD_STEPS.indexOf(s) + 1; write(`\n== ${s}\n`); onStep(step); };
  const fail = (error: string): BuildResult => { write(`\n!! ${error}\n`); log.warn('main build', BUILD_STEPS[step - 1], error); return { ok: false, step: Math.max(1, step), error }; };
  const git = async (args: string[], cwd = srcDir()) => {
    write(`$ git ${args.join(' ')}\n`);
    const r = await run('git', args, { cwd, timeoutMs: 10 * 60_000, signal });
    write(r.stdout + r.stderr);
    return r;
  };
  const line = async (cmd: string) => {
    write(`$ ${cmd}\n`);
    // CI off: electron-builder and npm behave as at the user's own `npm run dist:win`.
    return runLine(cmd, srcDir(), left(), { out: write, signal, env: { CI: '' } });
  };
  try {
    enter('fetch');
    if (!fs.existsSync(path.join(srcDir(), '.git'))) {
      fs.rmSync(srcDir(), { recursive: true, force: true });
      if ((await git(['clone', '--filter=blob:none', '--no-tags', REPO_GIT, srcDir()], buildRoot())).code !== 0) return fail('git clone failed');
    }
    // A build stopped mid-git (the app quitting kills it) leaves the index locked, and every later reset would fail.
    // Only this clone's one build uses it, so a lock here is a stale one.
    fs.rmSync(path.join(srcDir(), '.git', 'index.lock'), { force: true });
    if ((await git(['fetch', '-q', 'origin', 'main'])).code !== 0) return fail('git fetch failed');
    if ((await git(['reset', '-q', '--hard', 'origin/main'])).code !== 0) return fail('git reset failed');
    // Last build's output goes; the packages and the voice engine stay (they take the longest to get).
    await git(['clean', '-q', '-fdx', '-e', '/node_modules', '-e', '/vendor/whisper']);
    const sha = (await git(['rev-parse', 'HEAD'])).stdout.trim();
    const count = Number((await git(['rev-list', '--count', 'HEAD'])).stdout.trim());
    const pkg = JSON.parse(fs.readFileSync(path.join(srcDir(), 'package.json'), 'utf8')) as { version?: string };
    const version = mainVersion(pkg.version ?? '', count);
    if (!version || !/^[0-9a-f]{40}$/.test(sha)) return fail('no version for this commit');
    write(`version ${version} (${sha})\n`);

    enter('install');
    const lock = crypto.createHash('sha256').update(lockContent(fs.readFileSync(path.join(srcDir(), 'package-lock.json'), 'utf8'))).digest('hex');
    const had = fs.existsSync(lockStamp()) ? fs.readFileSync(lockStamp(), 'utf8').trim() : null;
    if (needsInstall(lock, had, fs.existsSync(path.join(srcDir(), 'node_modules')))) {
      fs.rmSync(lockStamp(), { force: true });
      if ((await line('npm ci --no-audit --no-fund')).code !== 0) return fail('npm ci failed');
      fs.writeFileSync(lockStamp(), lock);
    }

    enter('package');
    const pack = await line(`npm run dist:win -- ${builderArgs(version, sha).join(' ')}`);
    if (pack.code !== 0 || pack.timedOut) return fail(signal.aborted ? 'stopped' : pack.timedOut ? 'npm run dist:win timed out' : 'npm run dist:win failed');

    enter('check');
    let feed: Feed | null = null;
    try { feed = feedFrom(fs.readFileSync(path.join(releaseDir(), 'latest.yml'), 'utf8')); } catch { /* checked below */ }
    const problem = buildProblem(feed, version, running) ?? (feed!.files.every((f) => fs.existsSync(path.join(releaseDir(), f))) ? null : 'installer missing');
    if (problem) return fail(problem);
    keepInstaller(feed!);
    write(`\nbuilt ${version}\n`);
    return { ok: true, version, sha, feed: feed!, dir: releaseDir() };
  } catch (e) {
    return fail((e as Error).message);
  } finally {
    aborter = null;
    try { fs.closeSync(logFd); } catch { /* closed */ }
  }
}

/** A copy of each built installer beside the clone, the newest two kept: running the one before is the way back. */
function keepInstaller(feed: Feed) {
  try {
    const dir = path.join(buildRoot(), 'installers');
    fs.mkdirSync(dir, { recursive: true });
    for (const f of feed.files.filter((x) => x.endsWith('.exe'))) fs.copyFileSync(path.join(releaseDir(), f), path.join(dir, f));
    for (const old of extraInstallers(fs.readdirSync(dir))) fs.rmSync(path.join(dir, old), { force: true });
  } catch (e) { log.warn('main build: installer not kept', (e as Error).message); }
}

/**
 * Serves a build's latest.yml and the files it names on 127.0.0.1 (a free port), for electron-updater's generic feed.
 * Anything else is refused. `close` stops it.
 */
export function serveBuild(dir: string, feed: Feed): Promise<{ url: string; close: () => void }> {
  const server = http.createServer((req, res) => {
    let name: string;
    try { name = decodeURIComponent((req.url ?? '/').split('?')[0].replace(/^\/+/, '')); } catch { res.writeHead(400).end(); return; }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
    if (!served(name, feed)) { res.writeHead(404).end(); return; }
    const file = path.join(dir, name);
    let size: number;
    try { size = fs.statSync(file).size; } catch { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-length': size, 'content-type': name.endsWith('.yml') ? 'text/yaml' : 'application/octet-stream' });
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({ url: `http://127.0.0.1:${port}/`, close: () => server.close() });
    });
  });
}

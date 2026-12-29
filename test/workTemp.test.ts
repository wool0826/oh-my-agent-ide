// Temporary files of finished tasks (T-0788): what is recognised, and above all what stays. All on temp folders; the
// clean-up's "now" is ten days ahead, so what a test just wrote counts as old.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { outputRoot, paths } from '../src/main/paths';
import { store } from '../src/main/store';
import { cleanWorkTemp, erase } from '../src/main/workTemp';
import {
  cleanLine, folderTask, isIn, isMentioned, isTaskFolder, mentionsIn, placesIn, plainHost, runsWith, taskOver, tempKind, workerFree,
} from '../src/shared/workTemp';
import type { Task, Worker } from '../src/shared/types';
import { loopTask } from './loopFixtures';

const DAY = 86400_000;
const START = Date.now();
const NOW = START + 10 * DAY;
const at = (days: number) => new Date(NOW - days * DAY).toISOString();
const over = (patch: Partial<Task> = {}): Task => loopTask('T-0001', { status: 'done', finishedAt: at(9), updatedAt: at(9), loop: null, ...patch });

const f = (...names: string[]) => names.map((name) => ({ name, dir: false }));
const d = (...names: string[]) => names.map((name) => ({ name, dir: true }));

test('workTemp: a browser profile, packages, caches and installer output are known by what lies in them', () => {
  assert.equal(tempKind('edge', [...f('Local State', 'Last Version'), ...d('Default')]), 'profile');
  assert.equal(tempKind('ff', f('compatibility.ini', 'times.json')), 'profile');
  assert.equal(tempKind('node_modules', f('.package-lock.json')), 'packages');
  assert.equal(tempKind('__pycache__', f('a.pyc')), 'cache');
  assert.equal(tempKind('release', [...f('builder-debug.yml'), ...d('win-unpacked')]), 'build');
});

test('workTemp: a name alone, or half of the marks, is not enough', () => {
  assert.equal(tempKind('profile', [...f('notes.md'), ...d('Default')]), null);
  assert.equal(tempKind('edge-profile', []), null);
  assert.equal(tempKind('userdata', [...f('Local State'), ...d('Cache')]), null, 'an Electron app keeps its data there');
  assert.equal(tempKind('node_modules', f('readme.md')), null);
  for (const name of ['dist', 'build', 'out', 'release', 'cache', 'tmp']) assert.equal(tempKind(name, f('index.html')), null, name);
});

test('workTemp: a task is over a day after its end, and only with its PR merged or closed', () => {
  assert.equal(taskOver(over(), false, NOW), true);
  for (const status of ['cancelled', 'failed'] as const) assert.equal(taskOver(over({ status }), false, NOW), true, status);
  for (const status of ['queued', 'running', 'waiting', 'paused', 'pr_open'] as const) assert.equal(taskOver(over({ status, finishedAt: null }), false, NOW), false, status);
  const pr = { branch: 'agent/t-0001', prUrl: 'https://github.com/o/r/pull/1' };
  assert.equal(taskOver(over({ ...pr, prState: 'OPEN' }), false, NOW), false);
  assert.equal(taskOver(over({ ...pr, prState: 'MERGED', mergedAt: at(5) }), false, NOW), true);
  assert.equal(taskOver(over({ ...pr, prState: 'MERGED', mergedAt: at(0.5) }), false, NOW), false, 'merged just now');
  assert.equal(taskOver(over({ finishedAt: at(0.5), updatedAt: at(0.5) }), false, NOW), false, 'ended just now');
});

test('workTemp: one open task or a fresh turn keeps the whole Worker out', () => {
  const w = { status: 'idle', lastActiveAt: at(8) } as Worker;
  const local = () => false;
  assert.equal(workerFree(w, [over()], local, NOW), true);
  assert.equal(workerFree(w, [over(), over({ status: 'paused', finishedAt: null })], local, NOW), false);
  assert.equal(workerFree({ ...w, lastActiveAt: at(0.5) }, [over()], local, NOW), false);
  assert.equal(workerFree({ ...w, status: 'running' } as Worker, [over()], local, NOW), false);
});

test('workTemp: a path is found in a text however it is written', () => {
  const rel = 'w-5/t-0001/edge';
  for (const text of ['FILE: C:\\h\\workspaces\\W-5\\T-0001\\edge\\a.png', '"C:\\\\h\\\\workspaces\\\\W-5\\\\T-0001\\\\edge"', 'see `/h/workspaces/W-5/T-0001/edge`.']) {
    assert.equal(isMentioned(rel, mentionsIn(text)), true, text);
  }
  assert.equal(isMentioned(rel, mentionsIn('/h/workspaces/W-5/T-0001/edge-2/a.png')), false);
  assert.equal(isMentioned(rel, mentionsIn('/h/workspaces/W-5/T-0001/report.md')), false);
  assert.equal(isIn(`${rel}/x`, placesIn('read (/h/workspaces/W-5/T-0001/edge) first')), true);
});

test('workTemp: the second path of a text and one with Korean right after it count too', () => {
  const rel = 'w-5/t-0001/edge';
  for (const text of ['/h/workspaces/W-5/T-0001/a.png, /h/workspaces/W-5/T-0001/edge', JSON.stringify('/h/workspaces/W-5/T-0001/a.png' + String.fromCharCode(10) + '/h/workspaces/W-5/T-0001/edge'), '/h/workspaces/W-5/T-0001/edge에 저장']) {
    assert.equal(isMentioned(rel, mentionsIn(text)), true, text);
  }
  assert.deepEqual(placesIn('/h/workspaces/W-5/a와 /h/workspaces/W-6/b를 읽기'), ['w-5/a', 'w-6/b']);
});

test('workTemp: packages stay beside a result that may need them, not beside a picture', () => {
  const rel = 'w-5/t-0001/app/node_modules';
  assert.equal(runsWith(rel, 'packages', ['w-5/t-0001/app/src/index.html']), true);
  assert.equal(runsWith(rel, 'packages', ['w-5/t-0001/app/shot.png', 'w-5/t-0001/tool.mjs']), false);
});

test('workTemp: cookies of a local page or the start page say nothing, any other site counts', () => {
  for (const h of ['127.0.0.1', 'localhost', '.bing.com', 'www.msn.com']) assert.equal(plainHost(h), true, h);
  for (const h of ['addons.mozilla.org', '.github.com', 'notbing.com', '192.168.0.1']) assert.equal(plainHost(h), false, h);
});

test('workTemp: the log line names the task, the kinds and the size', () => {
  assert.equal(folderTask('w-5/t0592/edge'), 'T-0592');
  assert.equal(folderTask('w-5/tmp/edge'), null);
  assert.equal(isTaskFolder('w-5/t-0592') && isTaskFolder('w-5') && !isTaskFolder('w-5/tmp'), true);
  assert.equal(cleanLine('T-0592', 'W-5', ['profile', 'packages', 'profile'], '1.5 MB'), 'temp files of T-0592 (W-5) removed: 2 browser profiles, 1 package folder; 1.5 MB freed');
});

// ---- on disk ----

let n = 100;
/** A Worker of its own with one finished task, and its workspace. */
function worker(patch: Partial<Task> = {}, w: Partial<Worker> = {}) {
  const id = `W-${++n}`, task = `T-0${n}`;
  store.loaded = true;
  store.data.workers.push({ id, title: '', status: 'idle', repo: null, cwd: '', taskIds: [task], lastActiveAt: at(9), createdAt: at(9), ...w } as Worker);
  store.data.tasks.push(over({ id: task, workerId: id, repo: null, ...patch }));
  const dir = path.join(outputRoot(id), task);
  fs.mkdirSync(dir, { recursive: true });
  return { id, dir, task: store.data.tasks.at(-1)! };
}
const put = (file: string, text = 'x') => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); return file; };
function profile(dir: string, host?: string) {
  put(path.join(dir, 'Local State'));
  put(path.join(dir, 'Last Version'));
  put(path.join(dir, 'Default', 'Preferences'));
  if (host) {
    fs.mkdirSync(path.join(dir, 'Default', 'Network'), { recursive: true });
    const db = new DatabaseSync(path.join(dir, 'Default', 'Network', 'Cookies'));
    db.exec(`create table cookies (host_key text); insert into cookies values ('${host}')`);
    db.close();
  }
  return dir;
}
const packages = (dir: string) => { put(path.join(dir, 'node_modules', '.package-lock.json')); return path.join(dir, 'node_modules'); };
const clean = (busy: (id: string) => boolean = () => false, now = NOW) => cleanWorkTemp(busy, now);
const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, stdio: 'pipe' });

test('workTemp: temporary folders go, results beside them stay, and the log says so', async () => {
  const { id, dir } = worker();
  fs.mkdirSync(paths().data, { recursive: true });
  const gone = [profile(path.join(dir, 'edge'), '127.0.0.1'), packages(path.join(dir, 'copy')), profile(path.join(outputRoot(id), 'tmp', 'p1'))];
  const kept = [put(path.join(dir, 'report.md')), put(path.join(dir, 'shot.png')), put(path.join(dir, 'copy', 'run.mjs')), put(path.join(dir, 'dist', 'index.html'))];
  await clean();
  assert.deepEqual(gone.filter((p) => fs.existsSync(p)), []);
  assert.deepEqual(kept.filter((p) => !fs.existsSync(p)), []);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['copy', 'dist', 'report.md', 'shot.png']);
  assert.match(fs.readFileSync(paths().appLog, 'utf8'), new RegExp(`temp files of T-0${n} \\(${id}\\) removed: 2 browser profiles, 1 package folder; `));
});

test('workTemp: a Worker with an open task, at work or unknown keeps everything', async () => {
  const open = worker({ status: 'waiting', finishedAt: null });
  const pr = worker({ branch: 'b', prUrl: 'https://github.com/o/r/pull/2', prState: 'OPEN' });
  const busy = worker();
  const stranger = path.join(outputRoot('W-9999'), 'T-0001');
  const all = [open.dir, pr.dir, busy.dir, stranger].map((x) => profile(path.join(x, 'edge')));
  await clean((id) => id === busy.id);
  assert.deepEqual(all.filter((p) => !fs.existsSync(p)), []);
});

test('workTemp: a Worker worktree is never looked at', async () => {
  const { id } = worker();
  const tree = path.join(paths().worktrees, 'demo', id);
  const all = [packages(tree), profile(path.join(tree, 'edge'))];
  await clean();
  assert.deepEqual(all.filter((p) => !fs.existsSync(p)), []);
});

test('workTemp: a link goes, what it points at stays, and nothing behind a link is looked at', async () => {
  const { dir } = worker();
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'outside-'));
  const real = packages(outside);
  const edge = profile(path.join(dir, 'edge'));
  fs.symlinkSync(outside, path.join(edge, 'Default', 'link'), 'junction');
  fs.symlinkSync(outside, path.join(dir, 'app'), 'junction');
  fs.mkdirSync(path.join(dir, 'other'));
  fs.symlinkSync(real, path.join(dir, 'other', 'node_modules'), 'junction');
  await clean();
  assert.equal(fs.existsSync(edge), false);
  assert.equal(fs.existsSync(path.join(real, '.package-lock.json')), true);
  assert.equal(fs.existsSync(path.join(dir, 'app')), true);
});

test('workTemp: a workspace that is itself a link is left alone', async () => {
  const { id, dir } = worker();
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'outside-'));
  const edge = profile(path.join(outside, 'T-1', 'edge'));
  fs.rmSync(dir, { recursive: true });
  fs.rmdirSync(outputRoot(id));
  fs.symlinkSync(outside, outputRoot(id), 'junction');
  await clean();
  assert.equal(fs.existsSync(edge), true);
});

test('workTemp: a folder a result, a message or a file in it points to stays', async () => {
  const a = worker(), b = worker(), c = worker(), e = worker();
  const noted = profile(path.join(e.dir, 'edge'));
  const note = put(path.join(paths().memory, 'notes.md'), `# Notes

- The test profile is ${noted}
`);
  const named = profile(path.join(a.dir, 'edge')), said = profile(path.join(b.dir, 'edge')), own = profile(path.join(c.dir, 'edge'));
  a.task.files = [put(path.join(named, 'Default', 'log.txt'))];
  put(path.join(own, 'login.png'));
  put(paths().chatFile, `${JSON.stringify({ id: 'c1', text: `The page is in ${said}.` })}\n`);
  await clean();
  fs.rmSync(paths().chatFile);
  fs.rmSync(note);
  assert.deepEqual([named, said, own, noted].filter((p) => !fs.existsSync(p)), []);
});

test('workTemp: a profile with a cookie of a real site, or cookies that cannot be read, stays', async () => {
  const { dir } = worker();
  const signedIn = profile(path.join(dir, 'signed'), '.addons.mozilla.org');
  const broken = profile(path.join(dir, 'broken'));
  put(path.join(broken, 'Default', 'Network', 'Cookies'), 'no database at all');
  const logins = path.join(dir, 'ff');
  for (const name of ['compatibility.ini', 'times.json', 'logins.json']) put(path.join(logins, name));
  const named = profile(path.join(dir, 'named'), 'github.com');
  fs.renameSync(path.join(named, 'Default'), path.join(named, 'Work'));
  put(path.join(named, 'Default', 'Preferences'));
  const page = profile(path.join(dir, 'page'), '127.0.0.1');
  put(path.join(page, 'Default', 'IndexedDB', 'https_app.example.com_0.indexeddb.leveldb', 'LOG'));
  await clean();
  assert.deepEqual([signedIn, broken, logins, named, page].filter((p) => !fs.existsSync(p)), []);
});

test('workTemp: in a repository only what git does not keep goes, and only with all work merged', async () => {
  const { dir } = worker();
  const origin = path.join(dir, 'origin');
  put(path.join(origin, '.gitignore'), 'node_modules\n');
  put(path.join(origin, 'a.txt'));
  git(origin, 'init', '-q', '-b', 'main');
  git(origin, 'add', '.');
  git(origin, 'commit', '-qm', 'a');
  const clone = (name: string) => { git(dir, 'clone', '-q', origin, name); packages(path.join(dir, name)); return path.join(dir, name); };
  const merged = clone('merged'), dirty = clone('dirty'), ahead = clone('ahead'), tracked = clone('tracked');
  packages(origin); // No remote: nobody can tell what is merged.
  put(path.join(dirty, 'a.txt'), 'changed');
  git(ahead, 'switch', '-qc', 'mine');
  git(ahead, 'commit', '-qm', 'b', '--allow-empty');
  git(ahead, 'switch', '-q', 'main');
  git(tracked, 'add', '-f', 'node_modules');
  await clean();
  const left = [merged, dirty, ahead, tracked, origin].map((p) => fs.existsSync(path.join(p, 'node_modules')));
  assert.deepEqual(left, [false, true, true, true, true]);
});

test('workTemp: a folder written in the last day waits, and goes at a later look', async () => {
  const { dir } = worker({}, { lastActiveAt: new Date(START - 9 * DAY).toISOString() });
  const task = store.data.tasks.at(-1)!;
  task.finishedAt = task.updatedAt = new Date(START - 9 * DAY).toISOString();
  const edge = profile(path.join(dir, 'edge'));
  await clean(undefined, START + 1000);
  assert.equal(fs.existsSync(edge), true);
  await clean();
  assert.equal(fs.existsSync(edge), false);
});

test('workTemp: a locked profile is left whole and tried again', { skip: process.platform !== 'win32' }, async () => {
  const { dir } = worker();
  const edge = profile(path.join(dir, 'edge'));
  const fd = fs.openSync(path.join(edge, 'Default', 'Preferences'), 'r');
  await clean();
  fs.closeSync(fd);
  assert.deepEqual(fs.readdirSync(edge).sort(), ['Default', 'Last Version', 'Local State']);
  await clean();
  assert.equal(fs.existsSync(edge), false);
});

test('workTemp: nothing goes while the state may be missing something', async () => {
  const { dir } = worker();
  const edge = profile(path.join(dir, 'edge'));
  store.restoredFrom = '2026-12-01';
  await clean();
  store.restoredFrom = null;
  assert.equal(fs.existsSync(edge), true);
});

test('workTemp: a read-only file does not stop the removal', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erase-'));
  fs.chmodSync(put(path.join(dir, 'a', 'b.txt')), 0o444);
  assert.equal(await erase(dir), true);
  assert.equal(fs.existsSync(dir), false);
});

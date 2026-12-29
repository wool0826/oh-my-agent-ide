// Removes the temporary files a Worker's finished tasks left in its workspace (T-0788), in the background: what they
// are and when they may go is in shared/workTemp.ts. It looks at the state each time, so tasks that ended while the app
// was closed are covered. Only <home>/workspaces/W-xx is looked at, never a worktree; links are never followed.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { worktreeClean } from './gitwork';
import { log } from './log';
import { listMemory } from './memory';
import { alive } from './mergeTests';
import { outputRoot, paths } from './paths';
import { store } from './store';
import { run, uid } from './util';
import { sizeText } from '../shared/diffView';
import { isLocalRepo } from '../shared/localRepo';
import { ACTIVE } from '../shared/taskStatus';
import {
  BROWSERS_OWN, EVERY_MS, FIRST_MS, GONE, QUIET_MS, REACH, cleanLine, dataHost, folderTask, isIn, isMentioned, isResultName, isTaskFolder,
  mentionsIn, placesIn, plainHost, runsWith, tempKind, workerFree, type Entry, type TempKind,
} from '../shared/workTemp';

const MAX_DEPTH = 10;
const fsp = fs.promises;

interface Found { abs: string; rel: string; kind: TempKind; entries: Entry[]; repo: string | null }

/** Lower-case path under the workspaces folder, as shared/workTemp.ts takes it. */
const relOf = (abs: string) => path.relative(paths().workspaces, abs).split(path.sep).join('/').toLowerCase();

/** What is in a folder, links left out: they are neither followed nor a sign of anything. */
async function read(dir: string): Promise<Entry[]> {
  return (await fsp.readdir(dir, { withFileTypes: true })).filter((e) => !e.isSymbolicLink()).map((e) => ({ name: e.name, dir: e.isDirectory() }));
}

/** The temporary folders under `dir`, not looked into further. `repo`: the closest folder at or above it that git keeps. */
async function find(dir: string, repo: string | null, depth = 0): Promise<Found[]> {
  const entries = await read(dir).catch(() => []);
  const rel = relOf(dir);
  const kind = isTaskFolder(rel) ? null : tempKind(path.basename(dir), entries);
  if (kind) return [{ abs: dir, rel, kind, entries, repo }];
  if (depth >= MAX_DEPTH) return [];
  const own = fs.existsSync(path.join(dir, '.git')) ? dir : repo;
  const out: Found[] = [];
  for (const e of entries) if (e.dir && e.name !== '.git') out.push(...await find(path.join(dir, e.name), own, depth + 1));
  return out;
}

/** The closest folder above the workspaces that git keeps, if any. */
function repoAbove(): string | null {
  for (let d = paths().workspaces; ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, '.git'))) return d;
    if (path.dirname(d) === d) return null;
  }
}

/** Git keeps something in the folder, or its repository has uncommitted or unmerged work, or git could not tell. */
async function gitNeeds(f: Found): Promise<boolean> {
  if (!f.repo) return false;
  const git = (...args: string[]) => run('git', args, { cwd: f.repo!, timeoutMs: 60_000 });
  const tracked = await git('ls-files', '--', path.relative(f.repo, f.abs));
  if (tracked.code !== 0 || tracked.stdout.trim() || !(await worktreeClean(f.repo))) return true;
  // A worktree shares its branches with others: only its own commit counts. A clone's are all its own.
  const own = fs.statSync(path.join(f.repo, '.git')).isDirectory() ? ['HEAD', '--branches'] : ['HEAD'];
  for (const base of ['origin/HEAD', 'origin/main', 'origin/master']) {
    const r = await git('rev-list', '--max-count=1', ...own, '--not', `refs/remotes/${base}`, '--');
    if (r.code === 0) return r.stdout.trim() !== '';
  }
  return true;
}

/** The hosts a cookie file has cookies of, or null when it cannot be read whole. Opened so that nothing is written. */
async function cookieHosts(file: string, sql: string): Promise<string[] | null> {
  if (!fs.existsSync(file)) return [];
  try {
    // Changes not in the file yet: it does not tell all.
    for (const more of ['-wal', '-journal']) if ((fs.statSync(file + more, { throwIfNoEntry: false })?.size ?? 0) > 0) return null;
    const url = pathToFileURL(file);
    url.search = '?immutable=1';
    // Loaded only here: Node still warns of it, and the app must start without it.
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(url, { readOnly: true });
    try { return db.prepare(sql).all().map((r) => String(r.host)); } finally { db.close(); }
  } catch { return null; }
}

/**
 * A browser profile that may be more than a test's: cookies or page data of a site the user could have signed in to,
 * passwords saved in Firefox, or a file someone put there. Edge copies the user's saved passwords into every new profile by itself, so
 * those say nothing.
 */
async function profileNeeded(f: Found): Promise<boolean> {
  const has = (name: string) => f.entries.some((e) => e.name === name);
  if (f.entries.some((e) => !e.dir && isResultName(e.name))) return true;
  for (const e of f.entries) {
    if (e.dir && !BROWSERS_OWN.test(e.name) && (await read(path.join(f.abs, e.name))).some((x) => !x.dir && isResultName(x.name))) return true;
  }
  const lists: (string[] | null)[] = [];
  if (has('compatibility.ini')) {
    if (has('logins.json') || has('signedInUser.json')) return true;
    lists.push(await cookieHosts(path.join(f.abs, 'cookies.sqlite'), 'select distinct host from moz_cookies'));
  }
  // Every folder: a profile can have any name (--profile-directory).
  for (const e of f.entries) {
    if (!e.dir) continue;
    const dir = path.join(f.abs, e.name);
    for (const at of ['Network/Cookies', 'Cookies']) lists.push(await cookieHosts(path.join(dir, at), 'select distinct host_key as host from cookies'));
    // A sign-in can be kept in the page's own data alone, without a cookie.
    for (const at of ['IndexedDB', 'default']) lists.push((await read(path.join(dir, at)).catch(() => [])).flatMap((x) => dataHost(x.name) ?? []));
  }
  return lists.some((hosts) => !hosts || !hosts.every(plainHost));
}

/** A browser runs on the profile. Asked of macOS's and Linux's lock, a link to "host-pid" or "ip:+pid": Windows refuses the move. */
async function profileOpen(dir: string): Promise<boolean> {
  for (const name of ['SingletonLock', 'lock']) {
    const pid = Number(/[-+](\d+)$/.exec(await fsp.readlink(path.join(dir, name)).catch(() => ''))?.[1]);
    if (pid && alive(pid)) return true;
  }
  return false;
}

/** The bytes in a folder, when a file in it was last written, and whether a repository lies in it. Links count for nothing. */
async function measure(dir: string): Promise<{ bytes: number; newest: number; git: boolean }> {
  const sum = { bytes: 0, newest: 0, git: false };
  for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
    const at = path.join(dir, e.name);
    if (e.name === '.git') sum.git = true;
    if (e.isSymbolicLink()) continue;
    if (e.isDirectory()) {
      const s = await measure(at);
      sum.bytes += s.bytes;
      sum.newest = Math.max(sum.newest, s.newest);
      sum.git ||= s.git;
    } else {
      const st = await fsp.lstat(at);
      // A hard link's space is freed with its last name.
      if (st.nlink <= 1) sum.bytes += st.size;
      sum.newest = Math.max(sum.newest, st.mtimeMs);
    }
  }
  return sum;
}

/** Removes a folder and what is in it: a link itself, never what it points at. What is locked stays; false when something did. */
export async function erase(dir: string): Promise<boolean> {
  let all = true;
  for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
    const at = path.join(dir, e.name);
    if (e.isDirectory() && !e.isSymbolicLink()) { all = await erase(at) && all; continue; }
    try { await fsp.unlink(at); } catch {
      // Windows refuses a read-only file; a link's own mode is left alone, as chmod would reach its target.
      try {
        if (e.isSymbolicLink()) throw new Error('link');
        await fsp.chmod(at, 0o666);
        await fsp.unlink(at);
      } catch { all = false; }
    }
  }
  if (all) try { await fsp.rmdir(dir); } catch { all = false; }
  return all;
}

/** The folder is where its path says, in the Worker's workspace: nothing on the way there is a link. */
async function isInPlace(root: string, abs: string): Promise<boolean> {
  try {
    const home = await fsp.realpath(paths().workspaces);
    const want = path.join(home, path.relative(paths().workspaces, abs));
    const under = path.join(home, path.relative(paths().workspaces, root)) + path.sep;
    const real = await fsp.realpath(abs);
    const same = (a: string, b: string) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
    return same(real, want) && same(real.slice(0, under.length), under);
  } catch { return false; }
}

/** Everything the app keeps that names a workspace: chat, tasks, decisions, attachments, bookmarks, memory. Throws when a file cannot be read. */
async function allMentions(): Promise<Set<string>> {
  const p = paths();
  const out = new Set<string>();
  for (const file of [p.state, p.chatFile, p.tasksDone, p.bookmarks, ...listMemory().map((m) => path.join(p.memory, m.path))]) {
    if (!fs.existsSync(file)) continue;
    let text = '';
    for await (const part of fs.createReadStream(file, { encoding: 'utf8', highWaterMark: 1 << 20 })) {
      text += part;
      for (const m of mentionsIn(text)) out.add(m);
      // A path cut by the end of this part is whole in the next one. Backslashes are doubled in JSON.
      text = text.slice(-REACH * 2);
    }
  }
  return out;
}

/** What came since allMentions() read the files, from memory: open cards, the end of the chat, tasks changed since. */
function newMentions(since: number): string[] {
  const { chat, decisions, tasks, attachments } = store.data;
  const from = new Date(since - 60_000).toISOString();
  return mentionsIn(JSON.stringify([chat.slice(-100), decisions, attachments, tasks.filter((x) => x.updatedAt >= from)]));
}

/** Workers with nothing left to do, by when they were last active: looked at again only after they worked again. */
const settled = new Map<string, string>();
let running: Promise<void> | null = null;

async function clean(busy: (workerId: string) => boolean, now: number) {
  // A state that is not whole does not say which files are results.
  if (!store.loaded || store.readOnly || store.restoredFrom || store.repaired.some((r) => r.missing)) return;
  const isLocal = (name: string) => isLocalRepo(store.repo(name));
  /** Asked again before each folder: a task may have come meanwhile. */
  const free = (id: string) => {
    const w = store.worker(id);
    return !!w && !busy(id) && workerFree(w, store.data.tasks.filter((x) => x.workerId === id || w.taskIds.includes(x.id)), isLocal, now);
  };
  let mentions: Set<string> | null = null;
  const since = Date.now();
  const above = repoAbove();
  for (const { id, lastActiveAt } of [...store.data.workers]) {
    if (!/^W-\d+$/.test(id) || settled.get(id) === lastActiveAt || !free(id)) continue;
    const root = outputRoot(id);
    let left = false;
    const done = new Map<string, { kinds: TempKind[]; bytes: number }>();
    for (const f of await find(root, above)) {
      try {
        if (!(await isInPlace(root, f.abs))) continue;
        const size = await measure(f.abs);
        if (f.kind !== 'rest') {
          mentions ??= await allMentions();
          const results = store.data.tasks.flatMap((x) => x.files.flatMap((file) => mentionsIn(file)));
          const reading = store.data.tasks.filter((x) => ACTIVE.has(x.status)).flatMap((x) => placesIn(x.prompt));
          if (isMentioned(f.rel, mentions) || isMentioned(f.rel, results) || isIn(f.rel, results) || runsWith(f.rel, f.kind, results)) continue;
          if (size.git || await gitNeeds(f) || (f.kind === 'profile' && await profileNeeded(f))) continue;
          if (now - size.newest < QUIET_MS || isIn(f.rel, reading) || (f.kind === 'profile' && await profileOpen(f.abs))) { left = true; continue; }
        }
        if (!(await isInPlace(root, f.abs)) || !free(id) || (f.kind !== 'rest' && isMentioned(f.rel, newMentions(since)))) { left = true; continue; }
        // Moved aside first: Windows refuses that while a file in it is open, so a folder in use stays whole.
        const gone = f.kind === 'rest' ? f.abs : path.join(path.dirname(f.abs), `${GONE}${uid().slice(0, 8)}`);
        if (gone !== f.abs) await fsp.rename(f.abs, gone);
        const whole = await erase(gone);
        if (!whole) left = true;
        const task = folderTask(f.rel) ?? store.worker(id)?.taskIds.at(-1) ?? 'no task';
        const d = done.get(task) ?? { kinds: [], bytes: 0 };
        d.kinds.push(f.kind);
        d.bytes += size.bytes - (whole ? 0 : (await measure(gone).catch(() => size)).bytes);
        done.set(task, d);
      } catch { left = true; /* locked or changed meanwhile: at a later look */ }
    }
    for (const [task, d] of done) if (d.bytes || d.kinds.some((k) => k !== 'rest')) log.info(cleanLine(task, id, d.kinds, sizeText(d.bytes)));
    if (!left) settled.set(id, lastActiveAt);
  }
}

/** One look at every Worker's workspace, one at a time. `busy`: the Worker is at work now, with or without a task. */
export function cleanWorkTemp(busy: (workerId: string) => boolean, now = Date.now()): Promise<void> {
  running ??= clean(busy, now).catch((e) => log.warn('temp files not looked at', e)).finally(() => { running = null; });
  return running;
}

export function startWorkTemp(busy: (workerId: string) => boolean) {
  setTimeout(() => void cleanWorkTemp(busy), FIRST_MS).unref();
  setInterval(() => void cleanWorkTemp(busy), EVERY_MS).unref();
}

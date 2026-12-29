// Which files in a Worker's workspace (<home>/workspaces/W-xx) are temporary and may go once its tasks are over
// (T-0788): test browser profiles, copied packages, caches and installer builds. In doubt a folder stays. Read and
// removed by main/workTemp.ts. Paths here are relative to the workspaces folder: lower case, with `/` ("w-55/t-0592/edge").
import { FINISHED, canReopen, prSettled, takesFeedback } from './taskStatus';
import type { Task, Worker } from './types';

/** How long nothing may have happened on a Worker, and nothing been written in a folder, before the folder goes. */
export const QUIET_MS = 86400_000;
/** The first look after the app started, and how often after that. */
export const FIRST_MS = 10 * 60_000;
export const EVERY_MS = 60 * 60_000;

type Over = Pick<Task, 'status' | 'finishedAt' | 'updatedAt' | 'mergedAt' | 'branch' | 'prUrl' | 'prState' | 'mergeCommit'>;

/**
 * The task is over for good: ended, its PR merged or closed (`local`, a repository without PRs: its branch merged),
 * no follow-up would reopen it, and a day has passed since.
 */
export function taskOver(x: Over, local: boolean, now: number): boolean {
  if (!FINISHED.has(x.status) || (x.prUrl && !prSettled(x)) || takesFeedback(x, local) || canReopen(x, now)) return false;
  const at = [x.finishedAt ?? x.updatedAt, x.mergedAt].map((t) => (t ? Date.parse(t) : 0));
  return now - Math.max(...at) >= QUIET_MS;
}

/** Nothing of the Worker's is running, waiting, paused, queued or in review, and it has been quiet for a day. */
export function workerFree(w: Pick<Worker, 'status' | 'lastActiveAt'>, tasks: readonly (Over & Pick<Task, 'repo'>)[], isLocal: (repo: string) => boolean, now: number): boolean {
  if (w.status !== 'idle' && w.status !== 'error' && w.status !== 'archived') return false;
  return now - Date.parse(w.lastActiveAt) >= QUIET_MS && tasks.every((x) => taskOver(x, !!x.repo && isLocal(x.repo), now));
}

export interface Entry { name: string; dir: boolean }
/** `rest`: what an earlier clean-up set aside and could not remove whole. */
export type TempKind = 'profile' | 'packages' | 'cache' | 'build' | 'rest';

/** The name a folder gets just before it is removed. */
export const GONE = '.oma-gone-';
const CACHES = new Set(['__pycache__', '.pytest_cache', '.mypy_cache', '.ruff_cache', '.parcel-cache', '.turbo']);

/** What kind of temporary folder this is by its name and what lies in it, or null: not one, or not surely. */
export function tempKind(name: string, entries: readonly Entry[]): TempKind | null {
  if (name.startsWith(GONE)) return 'rest';
  const file = (...n: string[]) => entries.some((e) => !e.dir && n.includes(e.name));
  const dir = (...n: string[]) => entries.some((e) => e.dir && n.includes(e.name));
  if (name === 'node_modules') return file('.package-lock.json', '.yarn-integrity', '.modules.yaml') || dir('.bin', '.pnpm') ? 'packages' : null;
  if (CACHES.has(name)) return 'cache';
  // Edge and Chrome, then Firefox. An app's own data folder (Electron) has no Default folder.
  if (file('Local State') && dir('Default') && (file('Last Version', 'Variations') || dir('ShaderCache', 'GrShaderCache', 'Crashpad'))) return 'profile';
  if (file('compatibility.ini') && file('prefs.js', 'times.json')) return 'profile';
  // electron-builder's output.
  if (file('builder-debug.yml', 'builder-effective-config.yaml') && entries.some((e) => e.dir && /-unpacked$|^mac(-|$)/.test(e.name))) return 'build';
  return null;
}

/** Folders of a browser profile that hold pictures or pages of the browser's own. */
export const BROWSERS_OWN = /^(?:Default|Profile \d+|Guest Profile|System Profile|thumbnails)$/;
/** A file someone made, at a place in a browser profile where the browser writes none. */
export const isResultName = (name: string) => /\.(?:png|jpe?g|webp|gif|svg|mp4|webm|pdf|md|html?|csv|tsv|zip|docx|xlsx|pptx)$/i.test(name);

/** A site whose cookie says nothing of a sign-in: a test's local page, or the browser's own start page. */
export function plainHost(host: string): boolean {
  const h = host.replace(/^\./, '').toLowerCase();
  return h === '' || h === 'localhost' || h.endsWith('.localhost') || h === '[::1]' || h === '0.0.0.0' || /^127\.\d+\.\d+\.\d+$/.test(h) || /(?:^|\.)(?:bing|msn)\.com$/.test(h);
}

/** The site a folder of a page's own data is of ("https_a.com_0.indexeddb.leveldb", Firefox: "https+++a.com^…"), or null. */
export const dataHost = (name: string): string | null => /^https?(?:_|\+\+\+)([^_+^]+)/.exec(name)?.[1] ?? null;

/** The text with every way of writing a path made one: `\`, `\\` (JSON) and `/` alike, a file URL's spaces, lower case. */
const flat = (text: string) => text.replace(/\\+/g, '/').replace(/%20/g, ' ').toLowerCase();
/** How much text after a Worker's folder is looked at: longer than any path there. */
export const REACH = 400;
// The path is looked at ahead, not taken, so a second path in the same words is found too.
const NAMED = new RegExp(`workspaces/+(?=(w-\\d+(?:/[^"\\n<>|*?]{0,${REACH}})?))`, 'g');

/** Everything in a text that names a workspace, each with the text that follows it (a path has no sure end). */
export function mentionsIn(text: string): string[] {
  return [...flat(text).matchAll(NAMED)].map((m) => m[1].replace(/\/+/g, '/'));
}

/** Some text names the folder or something in it. Korean goes on right after a path ("edge에"), so only ASCII makes a longer name. */
export function isMentioned(rel: string, mentions: Iterable<string>): boolean {
  for (const m of mentions) if (m.startsWith(rel) && !/[a-z0-9_-]/.test(m[rel.length] ?? ' ')) return true;
  return false;
}

/** The places a text names, cut at the first character that can end a path: rather a folder too high than one too low. */
export const placesIn = (text: string): string[] => mentionsIn(text).map((m) => m.replace(/(?:[^\x21-\x7e]|['`,;:()[\]{}]).*$/s, '').replace(/[./]+$/, ''));

/** The folder is one of the places, or in one. */
export const isIn = (rel: string, places: Iterable<string>): boolean => {
  for (const p of places) if (rel === p || rel.startsWith(`${p}/`)) return true;
  return false;
};

/** A result beside the packages or the build may need them to run: anything there but a picture, video or text. */
export function runsWith(rel: string, kind: TempKind, results: Iterable<string>): boolean {
  if (kind !== 'packages' && kind !== 'build') return false;
  const beside = rel.slice(0, rel.lastIndexOf('/') + 1);
  for (const r of results) if (r.startsWith(beside) && !/\.(?:png|jpe?g|webp|gif|mp4|webm|pdf|md|txt|csv|tsv)$/.test(r)) return true;
  return false;
}

/** The folder is a task's own output folder, or above one: never a candidate itself, whatever lies in it. */
export const isTaskFolder = (rel: string) => /^w-\d+(?:\/t-?\d+)?$/.test(rel);

/** The task a folder is of, by the name of its first folder ("t-0592", "t0752"), or null. */
export function folderTask(rel: string): string | null {
  const n = /^w-\d+\/t-?(\d+)(?=[/_-])/.exec(rel)?.[1];
  return n ? `T-${n.padStart(4, '0')}` : null;
}

const WORDS: Record<TempKind, string> = { profile: 'browser profile', packages: 'package folder', cache: 'cache folder', build: 'build output', rest: 'left-over folder' };

/** The app log's line for one clean-up of a task's files. */
export function cleanLine(task: string, worker: string, kinds: readonly TempKind[], size: string): string {
  const n = (Object.keys(WORDS) as TempKind[]).map((k) => [k, kinds.filter((x) => x === k).length] as const).filter(([, c]) => c);
  return `temp files of ${task} (${worker}) removed: ${n.map(([k, c]) => `${c} ${WORDS[k]}${c > 1 ? 's' : ''}`).join(', ')}; ${size} freed`;
}

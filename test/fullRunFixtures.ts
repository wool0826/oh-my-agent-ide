import { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { workers } from '../src/main/agents/workers';
import { AgentSession } from '../src/main/agents/session';
import { answer } from '../src/main/decisions';
import { answerFullRunCard, fullRuns } from '../src/main/fullRun';
import { checksBusy } from '../src/main/mergeTests';
import { queueMerge, runMergeQueue } from '../src/main/prmonitor';
import { store } from '../src/main/store';
import type { Repo, Task, Worker } from '../src/shared/types';

// What the tests of the full run after build-only merges share (T-0675): real local git repositories, the app's own merge
// queue and its real check runs; no Claude Code process is started. Import it once per test file: it loads the store and clears it.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-full-'));
process.on('exit', () => { try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }); } catch { /* the OS temp cleanup takes it */ } });
process.env.OMA_DATA_DIR = tmp;
process.env.OMA_FULL_RUN_QUIET_MS = '0';
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({
  home: path.join(tmp, 'home'), language: 'en', notifications: false, claudeRules: false, claudeMemory: false, selfReview: false,
  accounts: [{ id: 'acc', label: 'Test', kind: 'login', plan: 'team' }],
}));
AgentSession.prototype.send = function () { this.busy = true; this.ev.onStatus?.('busy', ''); };
AgentSession.prototype.setMode = async function (mode) { this.cfg.permissionMode = mode; };
store.load();

export const now = () => new Date().toISOString();
let n = 0;

/**
 * A local-only repository whose `npm test` writes the commit it runs on and then does what `runs` says for that run:
 * 'pass', 'fail', 'hang', or 'wait' (until the file `go` is there).
 */
export function fixture(name: string, runs: string[] = []) {
  const root = fs.mkdtempSync(path.join(tmp, `${name}-`));
  const [repo, wt, log, go] = ['repo', 'wt', 'runs.log', 'go'].map((x) => path.join(root, x)) as [string, string, string, string];
  fs.mkdirSync(repo);
  const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'config', 'user.name', 't');
  git(repo, 'config', 'user.email', 't@t');
  fs.writeFileSync(path.join(repo, 'run.mjs'), [
    'import fs from "node:fs";',
    'import { execFileSync } from "node:child_process";',
    `const log = ${JSON.stringify(log)}, go = ${JSON.stringify(go)}, runs = ${JSON.stringify(runs)};`,
    'fs.appendFileSync(log, `${execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim()} ${process.cwd()}\\n`);',
    'const what = runs[fs.readFileSync(log, "utf8").trim().split("\\n").length - 1] ?? "pass";',
    'if (what === "fail") { console.log("✖ adds two numbers (1.2ms)\\nboom"); process.exitCode = 1; }',
    'if (what === "hang") setInterval(() => {}, 1000);',
    'if (what === "wait") { const t = setInterval(() => { if (fs.existsSync(go)) clearInterval(t); }, 50); }',
  ].join('\n'));
  fs.writeFileSync(path.join(repo, 'package.json'), JSON.stringify({ scripts: { test: 'node run.mjs', build: 'node -e "process.exit(0)"' } }));
  git(repo, 'add', '.');
  git(repo, 'commit', '-q', '-m', 'init');
  git(repo, 'worktree', 'add', '-q', '--detach', wt, 'main');
  store.data.repos.push({ name, url: repo, path: repo, description: '', defaultBranch: 'main', addedAt: now(), local: true } as Repo);
  const lines = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : []);
  return {
    name, repo,
    tip: () => git(repo, 'rev-parse', 'main'),
    /** The commits its tests ran on, and where. */
    tested: () => lines().map((l) => l.slice(0, 40)),
    folders: () => lines().map((l) => l.slice(41)),
    go: () => fs.writeFileSync(go, ''),
    /** A finished task whose branch the merge queue takes in. */
    merge: async () => {
      const x = task(name, { status: 'done', finishedAt: now() });
      git(wt, 'switch', '-q', '-c', x.branch!, 'main');
      fs.writeFileSync(path.join(wt, `${x.id}.txt`), x.id);
      git(wt, 'add', '.');
      git(wt, 'commit', '-q', '-m', `work of ${x.id}`);
      queueMerge([x.id]);
      await until(() => !!x.mergeCommit, `${x.id} is merged`, runMergeQueue);
      return x;
    },
  };
}

export function task(repo: string, over: Partial<Task> = {}): Task {
  const id = `T-${++n}`;
  const w: Worker = {
    id: `W-${n}`, title: 'Worker', model: 'claude-opus-5-5', accountId: null, sessionId: `sid-${n}`, cwd: tmp, repo,
    status: 'idle', statusText: '', contextTokens: 0, taskIds: [id], createdAt: now(), lastActiveAt: now(), knowledge: '',
  };
  const x: Task = {
    id, title: `Task ${n}`, prompt: 'Do it.', kind: 'code', repo, workerId: w.id, status: 'running',
    branch: `agent/${id.toLowerCase()}`, prUrl: null, prState: null, summary: null, files: [], createdAt: now(), updatedAt: now(), startedAt: now(),
    finishedAt: null, reviewSyncedAt: null, seenCommentIds: [], ...over,
  };
  store.data.workers.push(w);
  store.data.tasks.push(x);
  return x;
}

export async function until(check: () => boolean, what: string, meanwhile?: () => Promise<void>) {
  for (let i = 0; i < 600; i++) {
    await meanwhile?.();
    if (check()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail(`timed out: ${what}`);
}

/** Nothing is about to run, running, or left to follow from a run. */
export const settled = (name: string) => until(() => !fullRuns.commands && !checksBusy() && store.data.fullRuns?.[name]?.phase !== 'testing', `${name} is settled`);
export const rec = (name: string) => store.data.fullRuns?.[name];
export const updates = () => store.data.pendingUpdates.join('\n');
export const events = (k: string) => store.data.chat.filter((c) => c.ev?.k === k).map((c) => c.text);
export const cards = () => store.data.decisions.filter((d) => d.fullRun && d.status === 'pending');
export const press = (label: string) => { const d = cards()[0]!; answer(d.id, label); return answerFullRunCard(d, label); };

/** The repair tasks made. */
export let repairs: Task[] = [];
/** Each repair task is made as a plain one, with no Worker started on it. */
export const stand = {
  repair: async (a: { title: string; prompt: string; repo: string }, created: (x: Task) => void) => { const x = task(a.repo, { title: a.title, prompt: a.prompt }); repairs.push(x); created(x); },
  runQueue: () => void runMergeQueue(),
};

beforeEach(() => {
  fullRuns.stop();
  workers.closeAll();
  Object.assign(store.data, { workers: [], tasks: [], chat: [], pendingUpdates: [], decisions: [], repos: [], mergeQueue: [], mergePolicy: [], notices: [], fullRuns: {} });
  repairs = [];
  fullRuns.start(stand);
});

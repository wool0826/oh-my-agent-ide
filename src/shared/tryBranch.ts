import type { Repo, Task } from './types';

/**
 * Trying a task's branch of this app before (or right after) merge (T-0497): the branch is checked out in a worktree
 * of its own, built, and started as a second app with its own data folder, fake agents and none of the user's
 * accounts or tokens. Here: which task can be tried, what is checked out, and what the preview starts with.
 */

/** The preview app's marker: its value (the task id) is shown on its badge and in its title. */
export const PREVIEW_ENV = 'OMA_PREVIEW';

/** What the preview checks out: the PR's merge commit once merged, the task's branch before. */
export type TryRef = { kind: 'merged'; prUrl: string; branch: string | null } | { kind: 'branch'; branch: string };

export interface TryView {
  taskId: string;
  /** Building covers the checkout, the install and the build; running is the preview window being open. */
  phase: 'building' | 'running';
}

/** This app's own repository: only its branches can start as a preview of the app. */
export function isAppRepo(r: Pick<Repo, 'name' | 'url'>): boolean {
  const url = (r.url ?? '').trim().toLowerCase().replace(/\.git$/, '').replace(/\/+$/, '');
  return r.name.toLowerCase() === 'oh-my-agent-ide' || /[/:]oh-my-agent-ide$/.test(url);
}

/** What a task's preview checks out, or null when the task cannot be tried. */
export function tryRef(x: Pick<Task, 'kind' | 'repo' | 'branch' | 'prUrl' | 'prState'>, repos: Pick<Repo, 'name' | 'url'>[]): TryRef | null {
  if (x.kind !== 'code' || !x.repo) return null;
  const repo = repos.find((r) => r.name === x.repo);
  if (!repo || !isAppRepo(repo)) return null;
  if (x.prState === 'MERGED' && x.prUrl) return { kind: 'merged', prUrl: x.prUrl, branch: x.branch };
  return x.branch ? { kind: 'branch', branch: x.branch } : null;
}

/** Settings copied into the preview: only the look and the language. Accounts, tokens, the Telegram bot and the home stay out. */
const LOOK_KEYS = ['language', 'theme', 'themeLight', 'themeDark', 'customThemes', 'fontFamily', 'fontSize'] as const;

/** The preview's settings.json: the user's look, its own home, and nothing that reaches outside (updates, tray, login, sounds). */
export function previewSettings(real: Record<string, unknown>, home: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of LOOK_KEYS) if (real[k] !== undefined) out[k] = real[k];
  return { ...out, home, updateCheck: false, quickKey: '', background: false, openAtLogin: false, notifications: false, sound: 'none', accounts: [] };
}

/**
 * Variables the preview must not get: those that point it at a test setup or at this app's data (it sets its own),
 * and the user's sign-ins (GitHub, Claude, OpenAI tokens and config folders), so nothing in it acts as the user.
 */
const DROP = /^(ELECTRON_RUN_AS_NODE|NODE_TEST_CONTEXT|NODE_OPTIONS|OMA_.*|GH_.*|GITHUB_.*|ANTHROPIC_.*|CLAUDE_.*|OPENAI_.*|CODEX_.*)$/i;

/** The preview's own folders: its data, and empty gh and Claude config folders in place of the user's. */
export interface PreviewDirs { data: string; gh: string; claude: string }

/** The preview's environment: this app's without data, test and sign-in variables, with fake agents and its own folders. */
export function previewEnv(base: Record<string, string | undefined>, dirs: PreviewDirs, taskId: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(base)) if (v !== undefined && !DROP.test(k)) env[k] = v;
  return { ...env, OMA_DATA_DIR: dirs.data, OMA_FAKE_AGENT: '1', [PREVIEW_ENV]: taskId, GH_CONFIG_DIR: dirs.gh, CLAUDE_CONFIG_DIR: dirs.claude };
}

/** True when `dir` is `real`, inside it or holding it (absolute paths): a preview folder must never be the user's own data. */
export function overlaps(dir: string, real: string): boolean {
  const norm = (p: string) => p.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase();
  const a = norm(dir), b = norm(real);
  return a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
}

/** The preview's window title. */
export const previewTitle = (taskId: string, appName: string) => `Preview · ${taskId} · ${appName}`;

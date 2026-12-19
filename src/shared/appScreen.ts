// capture_app_screen (T-0511): what the user sees in the app window, for a bug report that came without a picture.
// The page reports its state (renderer/ui/snapshot.ts); this keeps only the fields below, so nothing typed, no
// token and no setting's value goes out, whatever the page sends.

/** The page's stored layout keys that may be reported (sizes and folds only). */
export const LAYOUT_KEYS = ['oma.sideW', 'oma.insW', 'oma.viewW', 'oma.dockH', 'oma.sideMin', 'oma.insMin', 'oma.traySize', 'oma.diffLayout', 'oma.fvZoom', 'oma.botsFold'] as const;

/** Captures kept in the folder; older ones are removed at the next capture. */
export const CAPTURE_KEEP = 10;

export interface Region { id: string; x: number; y: number; w: number; h: number }
export interface OpenPart { id: string; kind: string }

export interface UiSnapshot {
  view: string | null;
  /** The selected Worker, its pane open or not, its tab, and the task it is on. */
  worker: string | null;
  workerOpen: boolean;
  workerTab: string | null;
  task: string | null;
  pair: { worker: string; tab: string } | null;
  repo: string | null;
  bot: string | null;
  memory: string | null;
  decision: string | null;
  inspectorTab: string | null;
  /** Settings' open pane, or null when Settings is closed. */
  settings: string | null;
  theme: string | null;
  page: { w: number; h: number; dpr: number; scrollW: number } | null;
  regions: Region[];
  open: OpenPart[];
  stored: Record<string, number | string>;
}

const MAX_ITEMS = 24;
/** An id, a view or a tab name: letters, digits, `-`, `_`, `.` and `:` only. */
const name = (v: unknown): string | null => (typeof v === 'string' && /^[\w.:-]{1,80}$/.test(v) ? v : null);
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100) / 100 : 0);
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.slice(0, MAX_ITEMS).filter((x) => x && typeof x === 'object') : []);

/** A memory file as the Memory view names it: a path inside the memory folder (`repos/oma.md`), never one outside. */
const memoryFile = (v: unknown): string | null => (typeof v === 'string' && /^[\w.-]+(\/[\w.-]+){0,3}$/.test(v) && !v.includes('..') ? v : null);
/** A dialog's kind is its class names (`dlg pub`): its title can hold an account or a name the user typed. */
const classes = (v: unknown): string => (typeof v === 'string' ? v.split(/\s+/).filter((c) => /^[\w-]{1,40}$/.test(c)).slice(0, 4).join(' ') : '');

/** The page's report, kept to the fields above; null when the page sent none. */
export function cleanSnapshot(raw: unknown): UiSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const p = (r.page ?? null) as Record<string, unknown> | null;
  const pair = (r.pair ?? null) as Record<string, unknown> | null;
  const stored: Record<string, number | string> = {};
  const st = (r.stored ?? {}) as Record<string, unknown>;
  for (const k of LAYOUT_KEYS) {
    const v = st[k];
    if (typeof v !== 'string' || !v) continue;
    stored[k] = /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v.slice(0, 20);
  }
  return {
    view: name(r.view), worker: name(r.worker), workerOpen: r.workerOpen === true, workerTab: name(r.workerTab), task: name(r.task),
    pair: pair && name(pair.worker) ? { worker: name(pair.worker)!, tab: name(pair.tab) ?? '' } : null,
    repo: name(r.repo), bot: name(r.bot), memory: memoryFile(r.memory), decision: name(r.decision),
    inspectorTab: name(r.inspectorTab), settings: name(r.settings), theme: name(r.theme),
    page: p ? { w: num(p.w), h: num(p.h), dpr: num(p.dpr), scrollW: num(p.scrollW) } : null,
    regions: list(r.regions).filter((x) => name(x.id)).map((x) => ({ id: name(x.id)!, x: num(x.x), y: num(x.y), w: num(x.w), h: num(x.h) })),
    open: list(r.open).filter((x) => name(x.id)).map((x) => ({ id: name(x.id)!, kind: classes(x.kind) })),
    stored,
  };
}

export interface WindowState { x: number; y: number; w: number; h: number; maximized: boolean; fullScreen: boolean; minimized: boolean; focused: boolean; zoom: number }

/** A capture's file name, by its time (sorts by time). */
export const captureName = (at: Date) => `screen-${at.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)}-${String(at.getMilliseconds()).padStart(3, '0')}.png`;

/** Captures past the newest `keep` (by name, which is by time): to be removed. Other files in the folder stay. */
export function oldCaptures(names: readonly string[], keep = CAPTURE_KEEP): string[] {
  return names.filter((n) => /^screen-\d{8}-\d{6}-\d{3}\.png$/.test(n)).sort().reverse().slice(keep);
}

/** The tool's answer: where the picture is (or why there is none), then the state as JSON. */
export function screenText(file: string | null, why: string | null, win: WindowState, ui: UiSnapshot | null): string {
  const head = file ? `Picture: ${file} (Read it to see the window).` : `No picture: ${why ?? 'the capture was empty'}.`;
  const state = { window: win, ui: ui ?? 'the page did not answer' };
  return `${head}\n${JSON.stringify(state, null, 1)}`;
}

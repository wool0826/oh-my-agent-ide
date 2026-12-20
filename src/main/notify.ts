import fs from 'node:fs';
import path from 'node:path';
import { BrowserWindow, Notification, app, nativeImage } from 'electron';
import { t, whenText } from './i18n';
import { loadSettings } from './settings';
import { Burst, inQuietHours } from '../shared/notifyRules';
import { newLimits, newWarnings, winName, type WarnAccount } from '../shared/usageForecast';
import { tellRemote } from './remote/bridge';

let win: BrowserWindow | null = null;
export function setWindow(w: BrowserWindow) { win = w; if (last.n) setBadge(last.n, last.png); }
/** The app's main window (capture_app_screen). */
export const mainWindow = () => (win && !win.isDestroyed() ? win : null);

/** Notifications with buttons or a click are kept from garbage collection until they close, or those do nothing. */
const live = new Set<Notification>();
/**
 * A decision's notification, kept until the decision is settled (T-0548): on Windows a toast that times out goes on
 * waiting in the Action Center, where its click and buttons must still work. Settled, it is taken back from there.
 */
const asking = new Map<string, Notification>();

/**
 * A decision is needed: the renderer plays the chosen sound and blinks the sidebar,
 * then an OS notification, taskbar flash (Windows) or Dock bounce (macOS).
 * The OS notification is silent because the app plays its own sound.
 */
const bursts = new Burst();
/** Do-not-disturb hours are on now: no sound and no OS notification. The inbox, the tray and the taskbar still show it. */
const quiet = () => { const s = loadSettings(); return inQuietHours(s.quietFrom, s.quietTo, new Date()); };

/**
 * `source` is who asks (a Worker's id, or the Dispatcher). Several decisions from one source within a few seconds
 * are one burst: the first sounds and notifies, the rest only show in the inbox.
 */
export function notifyDecision(id: string, title: string, body: string, actions: { text: string; run: () => void }[] = [], source = 'dispatcher') {
  const loud = !quiet() && bursts.allow(`decision:${source}`, Date.now());
  // The sidebar blinks either way; the sound plays only when this one may be loud.
  win?.webContents.send('decision-alert', loud);
  if (win && !win.isFocused()) {
    win.flashFrame(true);
    if (loud && process.platform === 'darwin') app.dock?.bounce('informational');
  }
  if (!loud || !loadSettings().notifications || !Notification.isSupported()) return;
  // The buttons show on macOS and on Windows (the toast's action buttons in Electron 45).
  const n = new Notification({ title, body, silent: true, actions: actions.map((a) => ({ type: 'button' as const, text: a.text })) });
  // A click opens the window at the decision's card (T-0548).
  n.on('click', () => openDecision(id));
  // A button answers the decision where it is; the window stays as it was.
  n.on('action', (e) => actions[e.actionIndex]?.run());
  asking.get(id)?.close();
  asking.set(id, n);
  // Dismissed, it is gone; timed out (Windows), it waits in the Action Center until the decision is settled.
  n.on('close', (e) => { if (e.reason !== 'timedOut' && asking.get(id) === n) asking.delete(id); });
  n.show();
}

/** The decision was answered or withdrawn: its notification leaves the screen and the Action Center. */
export function settleDecisionNotice(id: string) {
  const n = asking.get(id);
  asking.delete(id);
  n?.close();
}

/** Shows the window at a decision's card (its OS notification was clicked). */
export function openDecision(id: string) {
  // A notification can outlive the window (macOS, closed without the tray).
  const w = mainWindow();
  if (!w) return;
  if (w.isMinimized()) w.restore();
  w.show();
  w.focus();
  w.webContents.send('open-decision', id);
}

/**
 * A result or other news that needs no answer, under its own switch ("Notify when a task ends"). `source` groups a
 * burst, as for decisions. With `taskId`, a click opens the window on that task's result card.
 */
export function notifyInfo(title: string, body: string, source = title, taskId?: string) {
  const s = loadSettings();
  if (!s.notifyDone || win?.isFocused() || quiet() || !bursts.allow(`info:${source}`, Date.now())) return;
  showInfo(title, body, taskId);
}

/**
 * A task ended (done or failed): the task-end sound plays, focused window or not, as a decision's does; the OS
 * notification only while the window is not in front. Off with "Notify when a task ends", quiet in do-not-disturb
 * hours, and once per burst of one Worker.
 */
export function notifyTaskEnd(title: string, body: string, source: string, taskId: string) {
  if (!loadSettings().notifyDone || quiet() || !bursts.allow(`info:${source}`, Date.now())) return;
  win?.webContents.send('done-alert');
  if (!win?.isFocused()) showInfo(title, body, taskId);
}

function showInfo(title: string, body: string, taskId?: string) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, silent: true });
  n.on('click', () => { win?.show(); win?.focus(); if (taskId) win?.webContents.send('open-result', taskId); });
  live.add(n);
  n.on('close', () => live.delete(n));
  n.show();
}

/** What the taskbar or Dock badge shows now: the count, and whether Windows has an overlay image for it. */
export const badge = { n: 0, overlay: false };
/** The last count and image the window sent, put back on a window that comes after it. */
const last = { n: 0, png: '' };

/**
 * The waiting decisions on the app's taskbar button (T-0180, spec 2bA). Windows takes an overlay image, which the
 * window draws (a PNG data URL, 9+ past nine); macOS and Linux take the number. 0 clears it.
 */
/** Shows the window, at a task's result card when `taskId` is given (the Open on PC button on the phone). */
export function openOnScreen(taskId?: string | null) {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  if (taskId) win.webContents.send('open-result', taskId);
}

export function setBadge(n: number, png: string) {
  badge.n = Math.min(9999, Math.max(0, Math.floor(Number(n) || 0)));
  // A 32px badge is a few kB; anything far bigger is not one.
  if (png.length > 65536) png = '';
  last.n = badge.n; last.png = png;
  if (process.platform !== 'win32') { app.setBadgeCount(badge.n); return; }
  if (!win || win.isDestroyed()) return;
  const img = badge.n && png.startsWith('data:image/png;base64,') ? nativeImage.createFromDataURL(png) : null;
  win.setOverlayIcon(img && !img.isEmpty() ? img : null, img ? t('tray.decisions', { n: badge.n }) : '');
  badge.overlay = !!img && !img.isEmpty();
}

/** Account windows already past the threshold (shared/usageForecast.ts newWarnings); null until the first look. */
let warned: Set<string> | null = null;
/** The usage limits in force (usageForecast.ts newLimits), each told to the phone once. */
const limits = new Set<string>();
/** What the e2e checks: the usage warnings shown so far. */
export const usageNotes: string[] = [];

/**
 * An account crossed the usage warning threshold (T-0180, spec 8B): one OS notification per window period, with
 * its forecast. The first look after start only notes what is already past it: the strip's chip shows those.
 * The phone gets the same as a card (3A), and one when every account of a provider is at its limit, with the
 * `waiting` tasks; its own quiet hours apply there, not the computer's.
 */
export function notifyUsage(list: readonly (WarnAccount & { label: string; provider?: string })[], waiting = 0) {
  const s = loadSettings();
  const first = !warned;
  warned ??= new Set();
  const fresh = newWarnings(list, s.usageWarnAt, warned);
  const ended = newLimits(list, limits);
  if (first || !s.usageNotify) return;
  for (const l of ended) tellRemote({ type: 'limit', key: l.key, until: l.at ? whenText(Date.parse(l.at)) : null, waiting });
  for (const w of fresh) {
    const a = list.find((x) => x.id === w.id)!;
    const span = winName(w.win, a.windowMins);
    const out = s.usageForecast && w.exhaust !== null ? whenText(w.exhaust) : null;
    tellRemote({ type: 'usage', id: a.id, account: a.label, win: span, pct: w.pct, reset: w.reset ? whenText(Date.parse(w.reset)) : null, out });
    if (quiet()) continue;
    const vars = { name: a.label, w: span, p: w.pct };
    const body = out ? t('usage.notify', { ...vars, t: out }) : t('usage.notifyPct', vars);
    usageNotes.push(body);
    if (!Notification.isSupported()) continue;
    const n = new Notification({ title: body, silent: true });
    n.on('click', () => { win?.show(); win?.focus(); win?.webContents.send('usage-open'); });
    live.add(n);
    n.on('close', () => live.delete(n));
    n.show();
  }
}

const MIME: Record<string, string> = { '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac' };

/** A custom sound file as a data URL so the sandboxed renderer can play it. */
export function soundData(file: string): string | null {
  const mime = MIME[path.extname(file).toLowerCase()];
  if (!mime || !fs.existsSync(file)) return null;
  const st = fs.statSync(file);
  if (st.size > 8 * 1024 * 1024) return null;
  return `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
}

export const SOUND_EXTS = Object.keys(MIME).map((e) => e.slice(1));

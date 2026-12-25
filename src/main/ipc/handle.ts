/* eslint-disable @typescript-eslint/no-explicit-any -- IPC handlers take what the window sends; each checks its own arguments. */
import { ipcMain, type BrowserWindow } from 'electron';
import { log } from '../log';
import { mintPress, type UserPress } from '../userPress';
import type { AppState } from '../../shared/types';
import type { StateSender } from '../../shared/stateSync';

/** Channels whose next calls fail, and how many more (set only by the e2e hook `e2e:failNext`). */
export const failNext = new Map<string, number>();

/** What runs right before a channel's next answer (set only by the e2e hook `e2e:pushFirst`). */
export const beforeNext = new Map<string, () => void>();

/** One channel the window calls: its value as `{ ok, value }`, or the error's message as `{ ok: false, error }`. */
export function handle(channel: string, fn: (...args: any[]) => any) {
  ipcMain.handle(channel, async (_e, ...args) => {
    try {
      const n = failNext.get(channel);
      if (n) {
        if (n > 1) failNext.set(channel, n - 1); else failNext.delete(channel);
        throw new Error(`${channel} failed (e2e)`);
      }
      const before = beforeNext.get(channel);
      if (before) { beforeNext.delete(channel); before(); }
      return { ok: true, value: await fn(...args) };
    } catch (e) {
      log.error(`ipc ${channel}`, e);
      return { ok: false, error: (e as Error).message };
    }
  });
}

/** The app window, for handleUser; set by registerIpc. */
let userWindow: () => BrowserWindow | null = () => null;
export function setUserWindow(win: () => BrowserWindow | null) { userWindow = win; }

/**
 * A channel for what only the user may do (main/userPress.ts): `fn` gets a UserPress first, made only when the call
 * came from the app window's own page (not a frame inside it, a preview or another window).
 */
export function handleUser(channel: string, fn: (press: UserPress, ...args: any[]) => any) {
  ipcMain.handle(channel, async (e, ...args) => {
    try {
      const win = userWindow();
      if (!win || win.isDestroyed() || !e.senderFrame || e.senderFrame !== win.webContents.mainFrame) throw new Error(`${channel}: not from the app window`);
      return { ok: true, value: await fn(mintPress(), ...args) };
    } catch (err) {
      log.error(`ipc ${channel}`, err);
      return { ok: false, error: (err as Error).message };
    }
  });
}

/** A channel the window sends to without waiting for an answer (keys typed into the terminal); an error is only logged. */
export function listen(channel: string, fn: (...args: any[]) => void) {
  ipcMain.on(channel, (_e, ...args) => {
    try { fn(...args); } catch (e) { log.error(`ipc ${channel}`, e); }
  });
}

/** What the handlers need from main/index.ts: the window, the state push and the parts that follow the settings. */
export interface IpcContext {
  /** The folder of the built main script (for the quick message box's page). */
  here: string;
  win: () => BrowserWindow | null;
  snapshot: () => AppState;
  sender: StateSender;
  pushState: () => void;
  applyTheme: () => void;
  syncTray: () => void;
  syncLoginItem: () => void;
  syncAwake: () => void;
}

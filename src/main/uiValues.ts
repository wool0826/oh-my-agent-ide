// The UI values changed in Settings (T-0760), on the main process's side: putting them in use, back, and all at their
// default. It also hears Ctrl+Alt+0 before the page does, so the way back works when the page cannot be read or used.
// The rules are in shared/uiValues.ts; the page sets the panel widths, which only it stores.
import { BrowserWindow, nativeTheme, type WebContents } from 'electron';
import { TRIAL_MS, applyPatch, cleanDraft, needsTrial, nextChange, readDraft, resetPatch, uiResetKey, uiThemes, undone, type Change, type UiNews, type UiPatch } from '../shared/uiValues';
import type { Widths } from '../shared/panelWidth';
import { loadSettings, updateSettings } from './settings';

/** What the values reach besides the pages: the window's own colours and the state's push. */
interface Host { applyTheme(): void; pushState(): void }

const KEYS = ['theme', 'themeLight', 'themeDark', 'customThemes', 'fontSize', 'uiValues'] as const;
const now = (): UiPatch => { const s = loadSettings(); return structuredClone(Object.fromEntries(KEYS.map((k) => [k, s[k]]))) as unknown as UiPatch; };

class UiValues {
  private host: Host | null = null;
  /** The last change, to undo it. */
  private last: Change<UiPatch> | null = null;
  /** Runs while a change that made text unreadable waits to be kept. */
  private timer: NodeJS.Timeout | null = null;

  init(host: Host) { this.host = host; }

  private stop() { if (this.timer) clearTimeout(this.timer); this.timer = null; }

  private put(patch: UiPatch, kind: UiNews['kind'], trial = false) {
    updateSettings(patch);
    this.host?.applyTheme();
    this.host?.pushState();
    const news: UiNews = { kind, patch: now(), trial };
    for (const w of BrowserWindow.getAllWindows()) w.webContents.send('ui-values', news);
  }

  /** Puts a draft in use; `full` when it needs one more custom theme than there may be. */
  apply(draft: unknown, widths: Widths): 'ok' | 'full' {
    const s = loadSettings(), dark = nativeTheme.shouldUseDarkColors;
    const used = readDraft(s, dark, widths), d = cleanDraft(draft, used);
    const patch = applyPatch(s, dark, d);
    if (patch === 'full') return 'full';
    this.stop();
    const was = now(), trial = needsTrial(uiThemes(s, dark), d, used, !!this.last?.trial);
    this.put(patch, 'apply', trial);
    this.last = nextChange(this.last, 'apply', was, now(), trial);
    if (trial) this.timer = setTimeout(() => this.revert(), TRIAL_MS);
    return 'ok';
  }

  /** The change on trial stays. */
  keep() { this.stop(); if (this.last) this.last.trial = false; }

  /** Undoes the last change; a setting changed again since then stays as it is now. */
  revert() {
    this.stop();
    const l = this.last;
    this.last = null;
    if (l) this.put(undone(l, now()), 'revert');
  }

  resetAll() {
    this.stop();
    const was = now();
    this.put(resetPatch(loadSettings()), 'reset');
    this.last = nextChange(this.last, 'reset', was, now(), false);
  }

  /** The app quits: a change nobody kept is not there at the next start. */
  quit() { if (this.last?.trial) this.revert(); }

  /** The recovery key in a window, before its page gets the key. */
  watch(contents: WebContents) {
    contents.on('before-input-event', (e, input) => {
      const k = uiResetKey({ ...input, repeat: input.isAutoRepeat }, process.platform);
      if (k === 'pass') return;
      e.preventDefault();
      if (k === 'reset') this.resetAll();
    });
  }
}

export const uiValues = new UiValues();

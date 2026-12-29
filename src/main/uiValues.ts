// The UI values changed in Settings (T-0760), on the main process's side: putting them in use, back, and all at their
// default. It also hears Ctrl+Alt+0 before the page does, so the way back works when the page cannot be read or used.
// The rules are in shared/uiValues.ts; the page sets the panel widths, which only it stores.
import { BrowserWindow, nativeTheme, type WebContents } from 'electron';
import { TRIAL_MS, applyPatch, cleanDraft, lowCount, readDraft, resetPatch, uiResetKey, uiThemes, type UiNews, type UiPatch } from '../shared/uiValues';
import type { Widths } from '../shared/panelWidth';
import { loadSettings, updateSettings } from './settings';

/** What the values reach besides the pages: the window's own colours and the state's push. */
interface Host { applyTheme(): void; pushState(): void }

const KEYS = ['theme', 'themeLight', 'themeDark', 'customThemes', 'fontSize', 'uiValues'] as const;
const now = (): UiPatch => { const s = loadSettings(); return structuredClone(Object.fromEntries(KEYS.map((k) => [k, s[k]]))) as unknown as UiPatch; };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

class UiValues {
  private host: Host | null = null;
  /** The settings before the last change and as it left them, to undo it. */
  private last: { was: UiPatch; made: UiPatch } | null = null;
  /** Runs while a change that made text unreadable waits to be kept. */
  private trial: NodeJS.Timeout | null = null;

  init(host: Host) { this.host = host; }

  private put(patch: Partial<UiPatch>, kind: UiNews['kind'], trial = false) {
    updateSettings(patch);
    this.host?.applyTheme();
    this.host?.pushState();
    const news: UiNews = { kind, patch: now(), trial };
    for (const w of BrowserWindow.getAllWindows()) w.webContents.send('ui-values', news);
  }

  /** Puts a draft in use; `full` when it needs one more custom theme than there may be. */
  apply(draft: unknown, widths: Widths): 'ok' | 'full' {
    this.keep();
    const s = loadSettings(), dark = nativeTheme.shouldUseDarkColors;
    const d = cleanDraft(draft, readDraft(s, dark, widths));
    const patch = applyPatch(s, dark, d);
    if (patch === 'full') return 'full';
    const was = now(), trial = lowCount(uiThemes(s, dark), d) > 0;
    this.put(patch, 'apply', trial);
    this.last = { was, made: now() };
    if (trial) this.trial = setTimeout(() => this.revert(), TRIAL_MS);
    return 'ok';
  }

  /** The change on trial stays. */
  keep() { if (this.trial) clearTimeout(this.trial); this.trial = null; }

  /** Undoes the last change; a setting changed again since then stays as it is now. */
  revert() {
    this.keep();
    const l = this.last;
    if (!l) return;
    this.last = null;
    const is = now();
    this.put(Object.fromEntries(KEYS.filter((k) => same(is[k], l.made[k])).map((k) => [k, l.was[k]])), 'revert');
  }

  resetAll() {
    this.keep();
    const was = now();
    this.put(resetPatch(loadSettings()), 'reset');
    const made = now();
    // Pressed again with nothing left to reset: the first press can still be undone.
    if (!this.last || !same(was, made)) this.last = { was, made };
  }

  /** The app quits: a change nobody kept is not there at the next start. */
  quit() { if (this.trial) this.revert(); }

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

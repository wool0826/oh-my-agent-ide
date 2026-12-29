import { contextBridge, ipcRenderer, webUtils } from 'electron';

async function call(channel: string, ...args: unknown[]) {
  const r = await ipcRenderer.invoke(channel, ...args);
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

contextBridge.exposeInMainWorld('ide', {
  platform: process.platform,
  call,
  onState: (fn: (s: unknown) => void) => ipcRenderer.on('state', (_e, s) => fn(s)),
  onWorkerLog: (fn: (id: string, item: unknown) => void) => ipcRenderer.on('workerLog', (_e, id, item) => fn(id, item)),
  onDecisionAlert: (fn: (loud: boolean) => void) => ipcRenderer.on('decision-alert', (_e, loud) => fn(loud !== false)),
  /** The side question's thread changed (main/side.ts). */
  onSideState: (fn: (v: unknown) => void) => ipcRenderer.on('side-state', (_e, v) => fn(v)),
  /** The side terminal's runs changed (main/terminal.ts). */
  onTermState: (fn: (v: unknown) => void) => ipcRenderer.on('term-state', (_e, v) => fn(v)),
  /** The real terminal's tabs changed, and the output of one (main/pty.ts); `end` is where that piece ends in all of it. */
  onPtyState: (fn: (v: unknown) => void) => ipcRenderer.on('pty-state', (_e, v) => fn(v)),
  onPtyData: (fn: (id: string, d: string, end: number) => void) => ipcRenderer.on('pty-data', (_e, id, d, end) => fn(String(id), String(d), Number(end))),
  /** Keys typed, a new size and output drawn: sent without waiting for an answer, on these channels only. */
  ptySend: (what: 'write' | 'resize' | 'drawn', ...args: unknown[]) => { if (what === 'write' || what === 'resize' || what === 'drawn') ipcRenderer.send(`pty:${what}`, ...args); },
  onDoneAlert: (fn: () => void) => ipcRenderer.on('done-alert', () => fn()),
  onOpenResult: (fn: (taskId: string) => void) => ipcRenderer.on('open-result', (_e, id) => fn(String(id))),
  /** A decision's OS notification was clicked: its card opens. */
  onOpenDecision: (fn: (id: string) => void) => ipcRenderer.on('open-decision', (_e, id) => fn(String(id))),
  /** A usage warning's OS notification was clicked: the usage popover opens. */
  /** A resource reading (main/resources.ts). */
  onResSample: (fn: (p: unknown) => void) => ipcRenderer.on('res-sample', (_e, p) => fn(p)),
  onUsageOpen: (fn: () => void) => ipcRenderer.on('usage-open', () => fn()),
  /** Back or Forward from an app command (mouse side buttons, Back keys). */
  onNav: (fn: (dir: 'back' | 'forward') => void) => ipcRenderer.on('nav', (_e, dir) => fn(dir)),
  /** Ctrl/Cmd+W, caught by the window before the page: close what has the focus. */
  onCloseKey: (fn: () => void) => ipcRenderer.on('close-key', () => fn()),
  /** The UI values were applied, reset or put back (main/uiValues.ts). */
  onUiValues: (fn: (news: unknown) => void) => ipcRenderer.on('ui-values', (_e, news) => fn(news)),
  /** A zoom key while the file viewer has the pointer or the focus: 1 in, -1 out, 0 back to 100%. */
  onViewerZoom: (fn: (d: number) => void) => ipcRenderer.on('fv-zoom', (_e, d) => fn(Number(d))),
  /** The window entered or left full screen. */
  onFullScreen: (fn: (on: boolean) => void) => ipcRenderer.on('fullscreen', (_e, on) => fn(on === true)),
  /** A recording's sound (16 kHz Int16 samples) on its way to the voice engine, and the text it hears so far. */
  voicePcm: (id: string, pcm: ArrayBuffer) => ipcRenderer.send('voice:pcm', id, pcm),
  onVoicePartial: (fn: (id: string, p: { done: string; pending: string }) => void) => ipcRenderer.on('voice-partial', (_e, id, p) => fn(String(id), p)),
  /** The voice model's download on its way, done or failed. */
  onVoiceModel: (fn: (v: unknown) => void) => ipcRenderer.on('voice-model', (_e, v) => fn(v)),
  /** Absolute path of a dropped file or folder. */
  pathForFile: (f: File) => webUtils.getPathForFile(f),
});

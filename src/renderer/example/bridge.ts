// Loaded before anything else in the example frame (T-0760): what the app's modules find instead of the preload's bridge.
// Nothing here reaches the main process, this window's storage or its focus, and no press or key gets to a control, so
// the example can be drawn by the app's own code without doing anything.
const on = (window.frameElement as HTMLElement | null)?.dataset ?? {};

/** No answer ever comes: what waits for one draws what it has. */
const never = new Promise<never>(() => {});
const bridge: Record<string, unknown> = { platform: on.platform ?? '', call: () => never };
Object.defineProperty(window, 'ide', { value: new Proxy(bridge, { get: (o, k) => (k in o ? o[k as string] : () => undefined) }) });

/** Kept in memory only: the frame shares the window's origin, and with it the storage. */
const kept = new Map<string, string>();
Object.defineProperty(window, 'localStorage', {
  value: {
    get length() { return kept.size; },
    key: (i: number) => [...kept.keys()][i] ?? null,
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => { kept.set(k, String(v)); },
    removeItem: (k: string) => { kept.delete(k); },
    clear: () => kept.clear(),
  } satisfies Storage,
});

// A field in the editor keeps the focus while the example draws a screen that would take it.
HTMLElement.prototype.focus = () => {};

const BLOCKED = ['click', 'dblclick', 'auxclick', 'contextmenu', 'pointerdown', 'mousedown', 'mouseup', 'pointerup', 'touchstart', 'keydown', 'keypress', 'keyup', 'beforeinput', 'input', 'change', 'submit', 'dragstart', 'dragenter', 'dragover', 'drop', 'paste', 'cut', 'copy'];
for (const type of BLOCKED) window.addEventListener(type, (e) => { e.preventDefault(); e.stopImmediatePropagation(); }, { capture: true, passive: false });

export {};

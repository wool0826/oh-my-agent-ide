// The page zoom keys (T-0296): Ctrl (Cmd on macOS) with + or =, - and 0, from the main row or the number pad.
// Electron's default menu binds zoom in only to CmdOrCtrl+Plus, which Ctrl+= and Ctrl+Shift+= did not reach, so the
// window matches the keys itself (index.ts, before-input-event) and steps the zoom level as that menu does.

/** The part of Electron's `Input` the match reads. */
export interface ZoomInput { type: string; key: string; code: string; shift: boolean; control: boolean; meta: boolean; alt: boolean }
export type ZoomKey = 'in' | 'out' | 'reset';

/**
 * The zoom key this key press is, or null. The main row by the character typed, so any keyboard layout works and a
 * layout with another character on the US = or - place keeps it; the number pad by its place.
 */
export function zoomKey(i: ZoomInput, platform: string): ZoomKey | null {
  if (i.type !== 'keyDown' || i.alt) return null;
  const mod = platform === 'darwin' ? i.meta && !i.control : i.control && !i.meta;
  if (!mod) return null;
  if (i.key === '+' || i.key === '=' || i.code === 'NumpadAdd') return 'in';
  if (i.key === '-' || i.key === '_' || i.code === 'NumpadSubtract') return 'out';
  if (!i.shift && (i.key === '0' || i.code === 'Numpad0')) return 'reset';
  return null;
}

/** The zoom level after the key: half a level in or out, as Electron's zoomIn and zoomOut roles, and 0 to reset. */
export function nextZoomLevel(level: number, k: ZoomKey): number {
  return k === 'reset' ? 0 : level + (k === 'in' ? 0.5 : -0.5);
}

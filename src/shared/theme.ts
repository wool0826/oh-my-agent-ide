// The app's appearance: dark, light, or whatever the system is set to (decision 133).

export type Theme = 'dark' | 'light' | 'system';
export const THEMES: readonly Theme[] = ['dark', 'light', 'system'];

/** A stored value as a theme; anything else is dark, the app's first look. */
export function cleanTheme(v: unknown): Theme {
  return v === 'light' || v === 'system' ? v : 'dark';
}

/** The look in effect: `system` follows the OS. */
export function effectiveTheme(theme: Theme, systemDark: boolean): 'dark' | 'light' {
  return theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;
}

/**
 * The window's own colours, which the page cannot paint: the backdrop shown before the page draws (the same as
 * --bg-canvas) and the caption buttons Windows draws over the title bar.
 */
export function windowColors(look: 'dark' | 'light'): { background: string; symbol: string } {
  return look === 'dark' ? { background: '#131316', symbol: '#a1a1a6' } : { background: '#ececf0', symbol: '#4c4c53' };
}

/** The top strip's height (--toolbar-h in tokens.css): the one row of the page the window's own buttons lie over. */
export const STRIP_H = 56;

/** What the window draws over the strip (Electron's titleBarOverlay). */
export interface WindowButtons { height: number; color?: string; symbolColor?: string }

/** The strip's height in window points at the page's zoom (Ctrl+-, Ctrl+wheel): the zoom scales the page, not the window's buttons. */
const stripPoints = (zoom: number) => (Number.isFinite(zoom) && zoom > 0 ? Math.round(STRIP_H * zoom) : STRIP_H);

/**
 * The caption buttons on Windows and Linux, as tall as the top strip (T-0159), in the look's colour, over nothing of
 * their own. Their height follows the zoom: at a fixed 44 a zoomed-out strip left their hover fill hanging below it (T-0162).
 */
export function windowButtons(platform: string, look: 'dark' | 'light', zoom = 1): WindowButtons {
  return { height: stripPoints(zoom), color: '#00000000', symbolColor: windowColors(look).symbol };
}

/**
 * The traffic lights' frames as AppKit lays them out: 14 high, 60 from the close button's left to the zoom button's
 * right. Measured on the CI Mac (macOS 26): at position (22, 22) the window reported a 104×58 box (T-0217).
 */
export const LIGHTS_FRAME_H = 14;
export const LIGHTS_SPAN = 60;

/**
 * Where macOS puts the close button's frame (trafficLightPosition, window points from the top left): centred on the
 * strip's middle line, and as far from the left edge as from the top, at the page's zoom (T-0217).
 * - Not the system's own x: that one is made for a 28pt title bar (9 on macOS 26, about 6 on macOS 27), and in the 56
 *   strip it put the lights against the window's corner.
 * - With `titleBarOverlay: true`, not a height: a position beside a height is what electron#49183 misplaces on macOS 26.
 * - The page lays out from the box the window then reports (env(titlebar-area-x/-height)), not from these numbers,
 *   so lights of another size on another macOS move the strip's buttons with them.
 */
export function lightsPosition(zoom = 1): { x: number; y: number } {
  const y = Math.max(0, Math.round((stripPoints(zoom) - LIGHTS_FRAME_H) / 2));
  return { x: y, y };
}

/** The box Electron reports around the lights at that position (the frames, with the position as a margin on every side). */
export function lightsBox(zoom = 1): { w: number; h: number } {
  const p = lightsPosition(zoom);
  return { w: 2 * p.x + LIGHTS_SPAN, h: 2 * p.y + LIGHTS_FRAME_H };
}

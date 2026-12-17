// The window opens where the last run left it (5A); shared/windowState.ts decides where that is on today's screens.
import { BrowserWindow, screen } from 'electron';
import { store } from './store';
import { debounce } from './util';
import { boundsToKeep, parseWindowState, placeWindow, type Rect, type WindowState } from '../shared/windowState';

let kept: BrowserWindow | null = null;

/**
 * For the end-to-end tests, whose window starts hidden: shows it without the focus, moves it, sizes its page or
 * maximizes it, and says where it is and how it is shown. `size` makes the page that size even on a smaller screen, so
 * what follows the real window (the title bar area beside the window buttons) matches an emulated page of that size.
 */
export function e2eWindow(op: { show?: boolean; bounds?: Rect; size?: { width: number; height: number }; maximize?: boolean }) {
  const w = kept;
  if (!w || w.isDestroyed()) return null;
  if (op.show && !w.isVisible()) w.showInactive();
  if (op.bounds) w.setBounds(op.bounds);
  // setBounds, not setContentSize: Windows keeps the title bar area where it was after the latter.
  if (op.size) w.setBounds({ ...w.getBounds(), width: Math.round(op.size.width), height: Math.round(op.size.height) });
  if (op.maximize) w.maximize();
  const [width, height] = w.getContentSize();
  return { shown: w.isVisible(), bounds: w.getNormalBounds(), content: { width, height }, maximized: w.isMaximized() };
}

/** Where the window opens: the saved place fitted to the screens there are now. */
export function windowPlace(): WindowState {
  const saved = store.loaded ? parseWindowState(store.data.session?.window) : null;
  const primary = screen.getPrimaryDisplay().id;
  return placeWindow(saved, screen.getAllDisplays().map((d) => ({ workArea: d.workArea, primary: d.id === primary })));
}

/**
 * Maximizes or fills the screen as the last run did, once the window shows (it may start in the tray), and from
 * then on keeps where it is for the next start. A minimized window keeps the place it had before.
 */
export function keepWindowPlace(win: BrowserWindow, place: WindowState) {
  kept = win;
  // Windows makes a window on a scaled screen a few pixels bigger than asked; setting the bounds again is closer.
  win.setBounds(place.bounds);
  const opened = win.getNormalBounds();
  let shown = false;
  const restore = () => {
    if (shown) return;
    shown = true;
    if (place.fullScreen) win.setFullScreen(true);
    else if (place.maximized) win.maximize();
  };
  if (win.isVisible()) restore(); else win.once('show', restore);
  const save = () => {
    if (win.isDestroyed()) return;
    // macOS can tell 'show' late (it goes by the window's occlusion): a window on screen has been shown.
    if (!shown && win.isVisible()) restore();
    if (!shown || win.isMinimized() || !store.loaded) return;
    store.saveSession({ window: { bounds: boundsToKeep(win.getNormalBounds(), opened, place.bounds), maximized: win.isMaximized(), fullScreen: win.isFullScreen() } satisfies WindowState });
  };
  const soon = debounce(save, 500);
  win.on('resize', soon);
  win.on('move', soon);
  win.on('maximize', soon);
  win.on('unmaximize', soon);
  win.on('enter-full-screen', soon);
  win.on('leave-full-screen', soon);
  win.on('close', save);
}

// capture_app_screen (T-0511): a picture of the app's own window (its page only, never the desktop or another window)
// and what it shows. Read-only: a minimized or hidden window is not brought back for it.

import fs from 'node:fs';
import path from 'node:path';
import { paths } from './paths';
import { log } from './log';
import { mainWindow } from './notify';
import { captureName, cleanSnapshot, oldCaptures, screenText, type WindowState } from '../shared/appScreen';

export const capturesDir = () => path.join(paths().home, 'captures');

export async function captureAppScreen(): Promise<string> {
  const win = mainWindow();
  if (!win) return 'No app window is open.';
  const b = win.getBounds();
  const state: WindowState = {
    x: b.x, y: b.y, w: b.width, h: b.height, maximized: win.isMaximized(), fullScreen: win.isFullScreen(),
    minimized: win.isMinimized(), focused: win.isFocused(), zoom: win.webContents.getZoomFactor(),
  };
  const wc = win.webContents;
  // A fixed read of the page's own report; nothing typed goes in.
  const raw = await wc.executeJavaScript('typeof window.omaUiSnapshot === "function" ? window.omaUiSnapshot() : null').catch((e: Error) => { log.warn('capture', e.message); return null; });
  let file: string | null = null;
  let why: string | null = null;
  if (state.minimized || !win.isVisible()) why = state.minimized ? 'the window is minimized' : 'the window is hidden';
  else {
    try {
      const img = await wc.capturePage();
      if (img.isEmpty()) why = 'the capture was empty';
      else {
        const dir = capturesDir();
        fs.mkdirSync(dir, { recursive: true });
        file = path.join(dir, captureName(new Date()));
        fs.writeFileSync(file, img.toPNG());
        for (const n of oldCaptures(fs.readdirSync(dir))) fs.rmSync(path.join(dir, n), { force: true });
      }
    } catch (e) {
      why = `the capture failed (${(e as Error).message})`;
      file = null;
    }
  }
  return screenText(file, why, state, cleanSnapshot(raw));
}

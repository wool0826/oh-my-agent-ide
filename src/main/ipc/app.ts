import fs from 'node:fs';
import path from 'node:path';
import { app, shell } from 'electron';
import { handle } from './handle';
import { log } from '../log';
import { paths } from '../paths';
import { PREVIEW } from '../../shared/filePreview';
import { opensSafely } from '../../shared/openSafe';
import { revealAttachment, savePastedImage, stageAttachments } from '../attachments';
import { applyUpdate, buildUpdate, recheckUpdate, restartIntoUpdate } from '../update';
import { buildLog } from '../selfBuild';
import { updateBlockers } from '../snapshot';
import { fakeMode } from '../fake';
import { e2eOpened } from './e2e';
import { autoSleep } from '../sleep';
import { editorsFound, openWith, type OpenWhat } from '../openWith';
import { setBadge } from '../notify';
import { store } from '../store';
import { diffFile, filePreview, servePages, viewFile } from '../previews';
import { resources } from '../resources';
import { readUsageTab } from '../usageRead';

/** Whether the zoom keys go to the file viewer (T-0506): the window catches them before any frame (index.ts). */
export const viewerZoom = { keys: false };

/** Opening links and files on the computer, pasted images, the version, restarting into an update, and sleep when done. */
export function registerAppIpc() {
  // The resource monitor (T-0390): the readings kept so far, and whether the window shows them in full now.
  handle('res:history', () => resources.history());
  handle('res:want', (full: boolean) => resources.want(full === true));
  // The Monitor's usage tab (T-0578): what the tasks of a period cost, from the same reading as usage_report.
  handle('usage:report', (period: string) => readUsageTab(period));
  handle('open:external', (url: string) => {
    if (fakeMode()) { e2eOpened.push(['open:external', url]); return; }
    if (/^https?:\/\//.test(url)) return shell.openExternal(url);
  });
  handle('open:path', async (p: string) => {
    if (fakeMode()) { e2eOpened.push(['open:path', p]); return; }
    // A path an agent reported may be a program or a script: those are shown in their folder, not run.
    let dir = false;
    try { dir = fs.statSync(p).isDirectory(); } catch { /* openPath says it is missing */ }
    if (!opensSafely(p, dir) && fs.existsSync(p)) { shell.showItemInFolder(p); return; }
    const err = await shell.openPath(p);
    if (err) throw new Error(err);
  });
  // A screenshot pasted into a composer is kept under the IDE home, so the agent can still read it later.
  handle('attach:pasteImage', (type: string, bytes: Uint8Array) => savePastedImage(path.join(paths().data, 'pasted'), type, bytes));
  handle('reveal:path', (p: string) => shell.showItemInFolder(p));
  // An attached file in Explorer or Finder (T-0230): only paths in a composer or a sent message, never any other.
  handle('attach:stage', (box: string, files: string[]) => stageAttachments(box, files));
  handle('attach:reveal', (p: string) => revealAttachment(p, (f) => (fakeMode() ? e2eOpened.push(['attach:reveal', f]) : shell.showItemInFolder(f))));
  // A Worker's folder in the editor, a terminal or the file manager (item 3A); which editors this computer has.
  handle('open:with', (what: OpenWhat, folder: string) => openWith(what, String(folder ?? '')));
  handle('open:editors', () => editorsFound());
  handle('open:exists', (folder: string) => { try { return fs.statSync(String(folder)).isDirectory(); } catch { return false; } });
  // The Files tab (decision 321): which of the files it shows are gone, so their rows are dimmed and do not open.
  handle('files:missing', async (list: unknown) => {
    const ps = Array.isArray(list) ? list.filter((p): p is string => typeof p === 'string').slice(0, 500) : [];
    // A relative path would be read against the app's own folder: not known, so not called gone.
    const gone = await Promise.all(ps.map((p) => (path.isAbsolute(p) ? fs.promises.access(p).then(() => false, () => true) : false)));
    return ps.filter((_, i) => gone[i]);
  });
  // When each of the list's files was made (T-0563), in the order asked; null for one that is gone or whose disk keeps no such time.
  handle('files:born', (list: unknown) => Promise.all((Array.isArray(list) ? list.slice(0, 500) : []).map(async (p: unknown) => {
    if (typeof p !== 'string' || !path.isAbsolute(p)) return null;
    const ms = await fs.promises.stat(p).then((s) => s.birthtimeMs, () => 0);
    return ms > 0 ? new Date(ms).toISOString() : null;
  })));
  // A Files tab tile's preview (T-0300), for a tile on screen: only of a file some task reported.
  const reported = (f: string) => store.loaded && store.data.tasks.some((x) => (x.files ?? []).some((y) => y.trim() === f));
  handle('files:preview', (p: unknown, place: unknown) => filePreview(p, reported, place === 'card' ? PREVIEW.card : PREVIEW.thumb));
  // A reported .diff opened in its result card (T-0367): only a file some task reported, as a preview.
  handle('files:diff', (p: unknown) => diffFile(p, reported));
  // A reported Markdown or HTML file in the right sidebar's viewer (T-0502): only a file some task reported.
  handle('files:view', (p: unknown) => viewFile(p, reported));
  // The pointer or the focus is on the viewer (T-0506): the zoom keys zoom the file there, not the window.
  handle('files:zoomKeys', (on: unknown) => { viewerZoom.keys = on === true; });
  // Its HTML pages, through their own scheme (T-0503): the same files only.
  // And the image files beside them (T-0564), by the reported HTML files' folders.
  servePages(reported, () => (store.loaded ? store.data.tasks.flatMap((x) => (x.files ?? []).map((y) => y.trim())) : []));
  handle('app:version', () => app.getVersion());
  // The waiting decisions on the taskbar button or the Dock, with the overlay image the window drew for Windows.
  handle('app:badge', (n: number, png: string) => setBadge(n, String(png ?? '')));
  // The screen and the drafts not sent, kept for the next start (5A); the window reads them back once it loads.
  handle('session:get', () => (store.loaded ? { screen: store.data.session?.screen, drafts: store.data.session?.drafts } : null));
  handle('session:save', (s: { screen?: unknown; drafts?: unknown }) => {
    if (!store.loaded) return;
    // A pasted book in a composer is not worth a slow state file: the screen is kept, the drafts stay as they were.
    const big = JSON.stringify(s?.drafts ?? null).length > 1_000_000;
    store.saveSession(big ? { screen: s?.screen } : { screen: s?.screen, drafts: s?.drafts });
  });
  // Something the window noticed that belongs in the app log (a Worker drawn with another task than main's).
  // At most 50 a run, so a window stuck in a loop cannot fill the log.
  let warns = 0;
  handle('app:warn', (text: unknown) => { if (warns++ < 50) log.warn(`window: ${String(text).slice(0, 500)}`); });
  handle('app:relaunch', () => { if (restartIntoUpdate(updateBlockers())) return; app.relaunch(); app.quit(); });
  // Restart into the downloaded update; refused (false) while a Worker, a queued task or the Dispatcher is working.
  handle('update:apply', () => applyUpdate(updateBlockers()));
  // Check again after a check that failed (T-0571); false when the row holds a version, a build or a download.
  handle('update:check', () => recheckUpdate());
  // Update from main: build it here, then install once nothing is working (false: nothing to build, or a build runs).
  handle('update:build', () => buildUpdate());
  // The last main build's output, to see why it failed.
  handle('update:log', async () => {
    if (fakeMode()) { e2eOpened.push(['update:log', 'build.log']); return; }
    const err = await shell.openPath(buildLog());
    if (err) log.warn('build log', err);
  });
  // "Sleep when done" from the toolbar: on, or off (which also cancels a countdown).
  handle('sleep:set', (on: boolean) => (on ? autoSleep.arm('toolbar') : autoSleep.disarm('toolbar')));
}

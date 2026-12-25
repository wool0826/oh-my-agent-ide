// What the Files tab, the file viewer and the screenshot viewer do.
import { POP_GAP } from '../../shared/menu';
import { chatAll, renderChatInspector } from '../ui/chat';
import { closeShot, openShot, pickAxis, showShot, zoomShot } from '../ui/shotview';
import { mrow } from '../ui/popup';
import { $, call, esc, S, swapIn, t, ui } from '../ui/core';
import { go } from '../ui/history';
import { jumpToChat } from '../ui/palette';
import { revealLabel } from '../ui/openWith';
import { filesInOrder, pickFileDay, recheckFiles } from '../ui/files';
import { focusViewer, openViewer, outline, shownList, tocAsColumn, viewerAct, viewerZoom } from '../ui/fileView';
import { fileOpens } from '../../shared/fileView';
import { togglePanel } from '../ui/sidebar';
import { copyText } from '../ui/copy';
import { openWorker } from '../ui/goto';
import { closeCtxMenu, openCtxMenu } from '../ui/ctxmenu';

/** A report file in the right sidebar's viewer (T-0502): its Files tab, opened, at the viewer's own width (T-0504). */
function openInViewer(p: string, from?: HTMLElement) {
  // Taken before the Files tab gives way to the viewer: Left and Right follow the list as it is shown (T-0558).
  const list = from ? shownList(from, p, filesInOrder) : null;
  const other = ui.insTab !== 'files';
  ui.insTab = 'files';
  if (other) recheckFiles();
  if (ui.insMin) togglePanel('ins');
  void openViewer(p, renderChatInspector, list);
  if (from) focusViewer();
  if (other) swapIn($('#chat-ins'));
}

/** The chat item of a task's result: in the inbox, else in the chat loaded so far. */
function resultChatId(taskId: string): string | null {
  return (S!.results.find((c) => c.ref === taskId) ?? chatAll().find((c) => c.kind === 'result' && c.ref === taskId))?.id ?? null;
}

export async function filesAct(a: string, el: HTMLElement, e: Event, pass: () => void) {
  switch (a) {
    // The Files tab (ui/files.ts).
    case 'file-copy': void copyText(el, el.dataset.path ?? ''); break;
    case 'file-result': {
      const c = resultChatId(el.dataset.id ?? '');
      if (c) void jumpToChat(c); else if (el.dataset.worker) openWorker(el.dataset.worker);
      break;
    }
    case 'files-day': pickFileDay(el, renderChatInspector); break;
    // A report the viewer shows opens in the right sidebar's viewer (T-0502), from any screen (T-0550); the rest, and
    // a Ctrl/Cmd+click, in its app.
    case 'open-file': e.preventDefault();
      if (fileOpens(el.dataset.path ?? '', e instanceof MouseEvent && (e.ctrlKey || e.metaKey)) === 'viewer') {
        if (ui.view !== 'chat') go({ view: 'chat' });
        openInViewer(el.dataset.path!.trim(), el); break;
      }
      await call('open:path', el.dataset.path); break;
    case 'open-file-app': e.preventDefault(); await call('open:path', el.dataset.path); break;
    // The viewer's buttons; the outline is a menu while the viewer is too narrow for its column.
    case 'fv':
      if (el.dataset.fv === 'toc' && !tocAsColumn()) {
        const menu = $('#ctxmenu');
        if (!menu.hidden && menu.dataset.for === 'fv-toc') { menu.hidden = true; break; }
        menu.dataset.for = 'fv-toc';
        menu.innerHTML = outline().map((h) => mrow({ label: h.text, action: 'fv', attrs: ` data-fv="go" data-id="${esc(h.id)}"`, close: true })).join('');
        const r = el.getBoundingClientRect();
        openCtxMenu((w) => r.right - w, r.bottom + POP_GAP, el);
        break;
      }
      // As a column it opens no menu: the press closes another one, as any press outside it does.
      if (el.dataset.fv === 'toc') closeCtxMenu();
      viewerAct(el); break;
    case 'fv-more': {
      const menu = $('#ctxmenu');
      if (!menu.hidden && menu.dataset.for === 'fv-more') { menu.hidden = true; break; }
      const p = esc(el.dataset.path ?? '');
      menu.dataset.for = 'fv-more';
      const zr = (d: number, icon: string, label: string) => mrow({ label, icon, action: 'fv', attrs: ` data-fv="zoom" data-d="${d}"`, close: true });
      menu.innerHTML = zr(1, 's-plus', t('files.zoomIn')) + zr(-1, 's-minus', t('files.zoomOut')) + zr(0, 's-fit', `${t('files.zoomReset')} · ${viewerZoom()}%`)
        + mrow({ label: t('files.openApp'), icon: 's-external', action: 'open-file-app', attrs: ` data-path="${p}"`, close: true })
        + mrow({ label: revealLabel(), icon: 's-folder', action: 'reveal', attrs: ` data-path="${p}"`, close: true })
        + mrow({ label: t('open.copyPath'), icon: 's-copy', action: 'copy-url', attrs: ` data-href="${p}"`, close: true });
      const r = el.getBoundingClientRect();
      openCtxMenu((w) => r.right - w, r.bottom + POP_GAP, el);
      break;
    }
    case 'reveal': e.preventDefault(); await call('reveal:path', el.dataset.path); break;
    case 'att-reveal': e.preventDefault(); await call('attach:reveal', el.dataset.path); break;
    case 'shot-open': openShot(el); break;
    case 'shot-pick': showShot(Number(el.dataset.i)); break;
    case 'shot-axis': pickAxis(el); break;
    case 'shot-close': closeShot(); break;
    case 'shot-zoom': zoomShot(Number(el.dataset.d)); break;
    // Another module's action: said before the first await, so act() goes on in the same step.
    default: pass();
  }
}

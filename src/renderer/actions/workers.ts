// What the Worker view, the queue and the board do: a Worker's header and menus, its Changes tab, checkpoints,
// exports, stopping and cancelling.
import { reviewMessage } from '../../shared/diffComment';
import { type Screen, type WorkerFilter } from '../../shared/history';
import { POP_GAP } from '../../shared/menu';
import { moveTask, startHeld, startNow } from '../ui/queue';
import { pickBoardCol } from '../ui/board';
import { $, call, hhmm, t, toast, tryCall, ui, worker } from '../ui/core';
import { go } from '../ui/history';
import { openSettings } from '../ui/settings';
import { copyValue, folderThere, loadEditors, openFolder, openMenuHtml } from '../ui/openWith';
import { closePaneOf, openBesideOf } from '../ui/split';
import { foldAll, goTo, setLayout, showFocused, startComment, startFileComment, toggleFold } from '../ui/diffView';
import { closePublish, copyExport, exportMenuHtml, openPublish, publishGo, saveExport } from '../ui/exportMd';
import { renderSidebar } from '../ui/sidebar';
import { addDiffNote, archiveWorker, confirmCancel, openCheckpoints, renderCancelDialog, renderConfirmDialog, renderDiff, renderSession, renderWorkerInspector } from '../ui/workers';
import { jumpToTask, openWorker } from '../ui/goto';
import { closeCtxMenu, openCtxMenu, openQueueMenu } from '../ui/ctxmenu';
import { setFwd } from '../ui/composer';

export async function workersAct(a: string, el: HTMLElement, e: Event, pass: () => void) {
  const id = el.dataset.id ?? '';
  switch (a) {
    case 'worker-filter': go({ view: 'worker', wOpen: false, wFilter: (el.dataset.v || null) as WorkerFilter | null }); break;
    // The Worker composer: send a normal message past the open decision, or answer it after all (M7).
    case 'ws-fwd': if (ui.wSel) setFwd(ui.wSel, !ui.wFwd.has(ui.wSel)); $('#ws-input').focus(); break;
    case 'open-worker': openWorker(id); break;
    case 'task-ref':
      // Pressed in the dialog that says why a repository cannot be removed: it goes, so the task shows.
      if (jumpToTask(id) && ui.confirmAsk) { ui.confirmAsk = null; renderConfirmDialog(); }
      break;
    // Two Workers side by side (item 15A).
    case 'open-beside': closeCtxMenu(); openBesideOf(id); break;
    case 'pane-close': closePaneOf(el.dataset.v === 'pair' ? 'pair' : 'sel'); break;
    // A Worker's folder in the editor, a terminal or the file manager (item 3A).
    case 'open-editor': closeCtxMenu(); void openFolder(id, 'editor', () => openSettings('workspace')); break;
    case 'open-with': void openFolder(id, el.dataset.v ?? 'editor', () => openSettings('workspace')); break;
    case 'open-copy': {
      const text = copyValue(id, el.dataset.v ?? 'path');
      if (text) await navigator.clipboard.writeText(text).then(() => toast(t('sel.copied')), () => toast(t('copy.failed'), true));
      break;
    }
    case 'open-menu': {
      const menu = $('#ctxmenu');
      if (!menu.hidden && menu.dataset.for === 'open') { closeCtxMenu(true); break; }
      const w = worker(id);
      if (!w) break;
      const [, there] = await Promise.all([loadEditors(), folderThere(id)]);
      menu.dataset.for = 'open';
      menu.innerHTML = openMenuHtml(w, !there);
      ui.openMenu = id;
      el.setAttribute('aria-expanded', 'true');
      // Below the split button, its left edge on the button's.
      const r = (el.closest('.osplit') ?? el).getBoundingClientRect();
      openCtxMenu(r.left, r.bottom + POP_GAP, el);
      break;
    }
    // Exporting a Worker's work (item 12A): the header ⋯ menu and the publish dialog.
    case 'export-menu': {
      const menu = $('#ctxmenu');
      if (!menu.hidden && menu.dataset.for === 'export') { closeCtxMenu(true); break; }
      if (!worker(id)) break;
      menu.dataset.for = 'export';
      menu.innerHTML = exportMenuHtml(id);
      el.setAttribute('aria-expanded', 'true');
      const r = el.getBoundingClientRect();
      openCtxMenu(r.left, r.bottom + POP_GAP, el);
      break;
    }
    case 'export-copy': void copyExport(id); break;
    case 'export-save': void saveExport(id); break;
    case 'export-publish': void openPublish(id); break;
    case 'export-go': void publishGo(); break;
    case 'export-close': closePublish(); break;
    case 'export-copy-url': await navigator.clipboard.writeText(el.dataset.v ?? '').then(() => toast(t('sel.copied')), () => toast(t('copy.failed'), true)); break;
    case 'export-open-url': await call('open:external', el.dataset.v); break;
    case 'open-queued': ui.qSel = id; go({ view: 'worker', wSel: null, wOpen: false }); renderWorkerInspector(); break;
    case 'select-worker': openWorker(id); break;
    case 'close-session': go({ wOpen: false }); break;
    case 'ws-tab': go({ wTab: el.dataset.v as Screen['wTab'] }); break;
    case 'diff-refresh': ui.diffs.delete(id); renderSession(true); break;
    case 'grant-revoke': await call('task:revoke', id, el.dataset.key); break;
    case 'diff-note': {
      // Selecting text in the diff is not a click on its line.
      if (String(getSelection() ?? '')) break;
      const w = worker(ui.wSel);
      if (!w || !id) break;
      startComment(w.id, id.slice(w.id.length + 1), Number(el.dataset.i));
      renderDiff(w);
      $<HTMLTextAreaElement>('#dnote-in')?.focus();
      break;
    }
    case 'ckpt-menu': if (id) await openCheckpoints(el, id); break;
    case 'ckpt-cancel': { ui.ckptAsk = null; const w = worker(ui.wSel); if (w) renderDiff(w); break; }
    case 'ckpt-restore': {
      const a = ui.ckptAsk;
      if (!a) break;
      (el as HTMLButtonElement).disabled = true;
      const r = await tryCall('worker:restore', a.wid, a.ref);
      ui.ckptAsk = null;
      ui.diffs.delete(a.wid);
      toast(r.ok ? t('ckpt.done', { t: hhmm(a.at) }) : r.error, !r.ok);
      renderSession(true);
      break;
    }
    case 'diff-note-add': addDiffNote(); break;
    case 'diff-note-cancel': { const w = worker(ui.wSel); if (w) { ui.diffDraft.delete(w.id); renderDiff(w); } break; }
    case 'diff-note-del': {
      const w = worker(ui.wSel);
      if (!w || !id) break;
      const path = id.slice(w.id.length + 1), at = Number(el.dataset.i);
      ui.diffNotes.set(w.id, (ui.diffNotes.get(w.id) ?? []).filter((n) => !(n.path === path && n.at === at)));
      renderDiff(w);
      break;
    }
    case 'diff-notes-send': {
      const w = worker(ui.wSel);
      const msg = w ? reviewMessage(ui.diffNotes.get(w.id) ?? []) : '';
      if (!w || !msg) break;
      (el as HTMLButtonElement).disabled = true;
      // A failed send keeps the notes to send again (L8).
      const r = await tryCall('worker:send', w.id, msg, []);
      if (!r.ok) { (el as HTMLButtonElement).disabled = false; toast(r.error, true); break; }
      ui.diffNotes.delete(w.id);
      // A comment typed but not added was not in the message.
      if (!ui.diffDraft.get(w.id)?.text.trim()) ui.diffDraft.delete(w.id);
      go({ wTab: 'chat' });
      break;
    }
    case 'diff-file': case 'diff-goto': case 'diff-comment': case 'diff-big': case 'diff-layout': case 'diff-fold-all': {
      const w = worker(ui.wSel);
      if (!w) break;
      if (a === 'diff-file') toggleFold(w, id);
      else if (a === 'diff-goto') goTo(w, id);
      else if (a === 'diff-comment') startFileComment(w, id);
      else if (a === 'diff-big') ui.diffBig.add(id);
      else if (a === 'diff-layout') setLayout(el.dataset.v === 'split' ? 'split' : 'unified');
      else foldAll(w);
      renderDiff(w);
      if (a === 'diff-goto') showFocused();
      if (a === 'diff-comment') $<HTMLTextAreaElement>('#dnote-in')?.focus();
      break;
    }
    case 'queue-prompt': {
      if (!ui.qOpen.delete(id)) ui.qOpen.add(id);
      renderWorkerInspector();
      document.querySelector<HTMLButtonElement>(`[data-action="queue-prompt"][data-id="${CSS.escape(id)}"]`)?.focus();
      break;
    }
    case 'worker-stop':
      if (ui.stopping.has(id)) break;
      ui.stopping.add(id); renderSidebar();
      try { await call('worker:stop', id); } finally { ui.stopping.delete(id); renderSidebar(); }
      break;
    case 'task-pause':
    case 'task-resume':
      if (ui.pausing.has(id)) break;
      ui.pausing.add(id); renderSidebar();
      try { await call(a === 'task-pause' ? 'task:pause' : 'task:resume', id); } finally { ui.pausing.delete(id); renderSidebar(); }
      break;
    case 'worker-continue': {
      // A message to a Worker whose last task failed reopens that task (workers.ts, reopenLast). Once it is sent the
      // Worker runs and the screen is drawn again without the button, so only a failed send gives it back.
      (el as HTMLButtonElement).disabled = true;
      const r = await tryCall('worker:send', id, t('wk.continueMsg'), []);
      if (!r.ok) { (el as HTMLButtonElement).disabled = false; toast(r.error, true); }
      break;
    }
    case 'task-cancel': ui.cancelAsk = { ids: [id], all: false }; renderCancelDialog(); break;
    // A queued task's ⋯ (11B): its menu below the button, its right edge on the button's.
    case 'queue-menu': {
      const menu = $('#ctxmenu');
      if (!menu.hidden && menu.dataset.for === `queue:${id}`) { closeCtxMenu(true); break; }
      // Shown only on hover or focus: a button that is not drawn puts the menu at its row.
      const r = (el.offsetParent ? el : el.closest<HTMLElement>('.q-row, .bcard') ?? el).getBoundingClientRect();
      openQueueMenu(id, (w) => r.right - w, r.bottom + POP_GAP, el);
      break;
    }
    case 'board-col': pickBoardCol(el.dataset.v); break;
    case 'queue-move': { const v = el.dataset.v; if (v === 'next' || v === 'top' || v === 'pin') void moveTask(id, v); break; }
    case 'queue-start': void startHeld(id); break;
    case 'queue-start-now': void startNow(id); break;
    case 'queue-clear': ui.cancelAsk = { ids: [], all: true }; renderCancelDialog(); break;
    case 'cancel-dismiss': ui.cancelAsk = null; renderCancelDialog(); break;
    case 'cancel-ok': await confirmCancel(); break;
    case 'worker-archive': await archiveWorker(id); break;
    case 'worker-unarchive': await call('worker:unarchive', id); break;
    // Another module's action: said before the first await, so act() goes on in the same step.
    default: pass();
  }
}

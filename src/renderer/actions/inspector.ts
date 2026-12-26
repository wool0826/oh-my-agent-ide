// What the chat's right sidebar does: its tabs, the inbox's results and auto-answers, memos, scripts, bookmarks and
// suggestions.
import { insTabOf } from '../../shared/insRail';
import { focusAfter } from '../../shared/insPanes';
import { PAGE, pagesFor } from '../../shared/paging';
import { POP_GAP } from '../../shared/menu';
import { revealInPanel } from '../../shared/panelWidth';
import { addMemo, askMemoDel, removeMemo, renderChatInspector, saveSug, visibleAutos, markDecision, decisionCard } from '../ui/chat';
import { copyRequest, rerun, rerunInComposer } from '../ui/rerun';
import { startTry, stopTry } from '../ui/tryBranch';
import { revertAsk } from '../ui/revert';
import { $, call, S, shownOf, swapIn, t, toast, tryCall, ui } from '../ui/core';
import { go } from '../ui/history';
import { focusFirst } from '../ui/layer';
import { recheckFiles } from '../ui/files';
import { openMark, removeMark, toggleMark } from '../ui/marks';
import { scrollMotion } from '../ui/motion';
import { togglePanel } from '../ui/sidebar';
import { copyText } from '../ui/copy';
import { dropDraft } from '../ui/fieldDrafts';
import { cancelScriptEdit, editScript, pickScriptFolder, runScript, saveScript } from '../ui/scripts';
import { navItem, navItems } from '../ui/panes';
import { askConfirm } from '../ui/workers';
import { closeCtxMenu, openResultMenu } from '../ui/ctxmenu';

/** Puts back a cleared list: the one given (its toast's Undo), else the last one cleared (Ctrl/Cmd+Z). */
export function undoClear(u?: (typeof ui.undo)[number]) {
  const i = u ? ui.undo.indexOf(u) : ui.undo.length - 1;
  if (i < 0) return false;
  const [x] = ui.undo.splice(i, 1);
  void tryCall('chat:unclear', x.kind, x.ids).then((r) => {
    // Not put back: it can be undone again.
    if (!r.ok) ui.undo.push(x);
    toast(r.ok ? t('toast.undone') : r.error, !r.ok);
  });
  return true;
}

/**
 * Selects an item of the right sidebar's Inbox, Memos or Scripts: a click on its card, or on the row of "New script".
 * A switch, a link or a button inside a card does its own thing.
 */
async function pick(el: HTMLElement, e: Event) {
  const tgt = e.target as HTMLElement;
  if (tgt !== el && tgt.closest('input, a, button, textarea')) return;
  const id = el.dataset.id ?? '';
  const row = el.classList.contains('li');
  if (el.dataset.tab === 'inbox') { markDecision(id); (row ? el : decisionCard(id))?.focus(); return; }
  if (el.dataset.tab === 'memo') {
    if (ui.memoSel === id) return;
    // A memo being edited stays open with its draft; it is only no longer the selected one.
    ui.memoSel = id;
  } else if (el.dataset.tab === 'script') {
    if (ui.scriptSel === id) return;
    ui.scriptSel = id;
  } else return;
  ui.memoDel = null;
  renderChatInspector();
  // "New script" opens its form in the place of the row that was pressed.
  if (id === 'new' && el.dataset.tab === 'script' && focusFirst('#chat-ins [data-keep="script-name-new"]')) return;
  const slot = document.querySelector<HTMLElement>(`#chat-ins .pk[data-pick="${CSS.escape(id)}"]`);
  const card = slot?.querySelector<HTMLElement>(':scope > .pk-c');
  (row ? slot?.querySelector<HTMLElement>(':scope > .li') : card?.querySelector<HTMLElement>('textarea, input, button, a'))?.focus({ preventScroll: !row });
}

/** Focuses the list item with key `nav`. */
export function focusNav(nav: string | null, root?: HTMLElement) {
  const el = navItems(root).find((x) => x.dataset.nav === nav);
  el?.focus();
  el?.scrollIntoView({ block: 'nearest' });
}

/** Clears one result or auto-answer, with Undo; the focus on it goes to the next item (the one before it at the end). */
export async function clearOne(kind: 'result' | 'auto', id: string) {
  const key = `${kind === 'auto' ? 'aa' : 'res'}:${id}`;
  if (navItem(document.activeElement)?.dataset.nav === key) {
    const next = focusAfter(navItems().map((x) => x.dataset.nav ?? ''), key);
    // The last one gone: the focus waits on the sidebar's tab rather than being lost.
    if (next) focusNav(next); else document.querySelector<HTMLElement>('#ins-rail [role="tab"][aria-selected="true"]')?.focus();
  }
  const u = { kind, ids: [id] };
  const r = await tryCall('chat:clear', kind, [id]);
  if (!r.ok) { toast(r.error, true); return; }
  ui.undo.push(u);
  toast(t(kind === 'auto' ? 'toast.clearedOneAuto' : 'toast.clearedOneResult'), false, { label: t('toast.undo'), run: () => undoClear(u) });
}

export async function inspectorAct(a: string, el: HTMLElement, e: Event, pass: () => void) {
  const id = el.dataset.id ?? '';
  switch (a) {
    // An item on the rail opens on one press, with the panel put away too (T-0229).
    // The open item's button again puts the sidebar away; another item's switches to it, open (T-0256).
    case 'ins-tab': if (!ui.insMin && ui.insTab === insTabOf(el.dataset.v)) { togglePanel('ins'); break; }
      ui.insTab = insTabOf(el.dataset.v); if (ui.insTab === 'files') recheckFiles(); ui.memoDel = null; if (ui.insMin) togglePanel('ins'); renderChatInspector(); swapIn($('#chat-ins')); break;
    case 'form-err-x': if (id === 'memo' || id === 'script') { ui.formErr[id] = ''; renderChatInspector(); } break;
    case 'memo-add': await addMemo(); break;
    case 'pick': await pick(el, e); break;
    // Saved scripts (ui/scripts.ts). Run is the only way one starts.
    case 'script-save': await saveScript(id ?? 'new'); renderChatInspector(); break;
    case 'script-run': if (id) await runScript(id, el as HTMLButtonElement); break;
    case 'script-copy': {
      const cmd = S?.scripts?.find((x) => x.id === id)?.cmd;
      // The open card shows all of it, so its text can be selected when the clipboard says no.
      if (cmd != null) void copyText(el, cmd, el.closest('.memo.script.open')?.querySelector<HTMLElement>('.script-cmd') ?? null);
      break;
    }
    case 'script-cwd': pickScriptFolder(el, renderChatInspector); break;
    // Bookmarks (ui/marks.ts): a message's button, and the tab's rows.
    case 'mark': void toggleMark(el).then(() => { if (ui.insTab === 'mark') renderChatInspector(); }); break;
    case 'mark-open': void openMark(id, renderChatInspector); break;
    case 'mark-del': void removeMark(id).then(() => renderChatInspector()); break;
    case 'script-edit': if (id) { editScript(id); renderChatInspector(); document.querySelector<HTMLInputElement>(`#chat-ins [data-keep="script-name-${CSS.escape(id)}"]`)?.focus(); } break;
    case 'script-edit-cancel': cancelScriptEdit(); renderChatInspector(); break;
    case 'script-remove': if (ui.memoDel === id) { askMemoDel(null); await call('script:remove', id); } else askMemoDel(id ?? null); break;
    case 'memo-share': { const m = S!.memos.find((x) => x.id === id); if (m) await call('memo:update', id, { shared: !m.shared }); break; }
    case 'memo-edit': ui.memoEdit = id; ui.memoSel = id; ui.memoDel = null; renderChatInspector(); document.querySelector<HTMLTextAreaElement>(`[data-keep="memo-${id}"]`)?.focus(); break;
    case 'memo-edit-cancel': dropDraft(`memo-${ui.memoEdit}`); ui.memoEdit = null; renderChatInspector(); break;
    case 'memo-save': {
      const field = document.querySelector<HTMLTextAreaElement>(`[data-keep="memo-${id}"]`);
      const text = field?.value ?? '';
      // An emptied memo is not saved: the field stays open for the text, and Delete is the way to remove it.
      if (!text.trim()) { field?.focus(); break; }
      const r = await tryCall('memo:update', id, { text });
      // Not saved: the memo stays open with what was typed.
      if (!r.ok) { toast(r.error, true); break; }
      if (dropDraft(`memo-${id}`, text) && ui.memoEdit === id) ui.memoEdit = null;
      renderChatInspector();
      break;
    }
    case 'memo-remove': if (ui.memoDel === id) await removeMemo(id!); else askMemoDel(id ?? null); break;
    case 'res-more': {
      if (!ui.resOpen.delete(id)) ui.resOpen.add(id);
      renderChatInspector();
      document.querySelector<HTMLElement>(`[data-action="res-more"][data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
      break;
    }
    case 'clear-one': void clearOne(el.dataset.kind === 'auto' ? 'auto' : 'result', id); break;
    case 'clear': {
      const kind = el.dataset.kind as 'result' | 'auto';
      const ids = kind === 'auto' ? S!.autoAnswers.filter((x) => !x.cleared).map((x) => x.id) : S!.results.map((c) => c.id);
      const u = { kind, ids };
      const r = await tryCall('chat:clear', kind);
      if (!r.ok) { toast(r.error, true); break; }
      ui.undo.push(u);
      toast(t(kind === 'auto' ? 'toast.clearedAuto' : 'toast.clearedResults'), false, { label: t('toast.undo'), run: () => undoClear(u) });
      break;
    }
    case 'aa-select': {
      if (ui.view !== 'chat') go({ view: 'chat' });
      ui.aaSel = id;
      // An older one may be past the pages shown.
      const at = visibleAutos().findIndex((x) => x.id === id);
      if (at >= 0) ui.pages.set('autos', pagesFor(at, shownOf('autos', PAGE.autos), PAGE.autos));
      renderChatInspector();
      if (revealInPanel(ui)) document.getElementById(`aa-${id}`)?.scrollIntoView({ block: 'nearest', behavior: scrollMotion() });
      break;
    }
    case 'aa-edit': ui.aaEdit = id; ui.aaSel = id; renderChatInspector(); (document.querySelector(`[data-keep="aa-${id}"]`) as HTMLTextAreaElement | null)?.focus(); break;
    case 'aa-cancel': ui.aaEdit = null; renderChatInspector(); break;
    case 'sug-edit': ui.sugEdit = id; renderChatInspector(); document.querySelector<HTMLTextAreaElement>(`[data-keep="sug-${id}"]`)?.focus(); break;
    case 'sug-cancel': ui.sugEdit = null; renderChatInspector(); break;
    case 'sug-save': await saveSug(id); break;
    case 'sug-replace': await saveSug(id, true); break;
    case 'sug-dismiss': await call('suggest:dismiss', id); break;
    case 'aa-send': {
      const inp = document.querySelector<HTMLTextAreaElement>(`[data-keep="aa-${id}"]`);
      const v = inp?.value.trim();
      if (!v) { inp?.focus(); return; }
      const scope = ((document.getElementById(`scope-${id}`) as HTMLInputElement | null)?.value ?? 'once') as 'once' | 'preference';
      (el as HTMLButtonElement).disabled = true;
      const r = await tryCall('auto:correct', id, v, scope);
      // Not sent: the correction stays open with what was typed.
      if (!r.ok) { (el as HTMLButtonElement).disabled = false; toast(r.error, true); break; }
      if (ui.aaEdit === id) ui.aaEdit = null;
      renderChatInspector();
      break;
    }
    // A result's run actions (4B): its ⋯ opens the menu below the button, its right edge on the button's.
    case 'res-menu': {
      const menu = $('#ctxmenu');
      if (!menu.hidden && menu.dataset.for === `result:${id}`) { closeCtxMenu(true); break; }
      const r = el.getBoundingClientRect();
      openResultMenu(id, (w) => r.right - w, r.bottom + POP_GAP, el);
      el.setAttribute('aria-expanded', 'true');
      break;
    }
    case 'res-rerun': void rerun(id, 'again'); break;
    case 'task-try': void startTry(id); break;
    case 'task-revert': askConfirm(revertAsk(id)); break;
    case 'task-try-stop': stopTry(id); break;
    // From the board (14A) the request goes to the Dispatcher's composer, on the chat.
    case 'res-rerun-edit': if (ui.view !== 'chat') go({ view: 'chat' }); rerunInComposer(id, 'again'); break;
    case 'res-duplicate': if (ui.view !== 'chat') go({ view: 'chat' }); rerunInComposer(id, 'copy'); break;
    case 'res-copy-request': copyRequest(id); break;
    // Another module's action: said before the first await, so act() goes on in the same step.
    default: pass();
  }
}

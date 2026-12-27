// What a decision card does: answers, the steps of a card with several questions, folds, and going to the card.
import { renderChatInspector, renderChatTray, markDecision, decisionCard, forgetChatTray } from '../ui/chat';
import { renderToday } from '../ui/today';
import { closeShot, openOptionShots } from '../ui/shotview';
import { $, S, toast, tryCall, ui } from '../ui/core';
import { go } from '../ui/history';
import { forgetWsTray, renderComposerDecision } from '../ui/workers';
import { flashCard, goWaiting } from '../ui/goto';
import { answerDropped, cardReached } from '../ui/decisionLock';
import { focusWords, pressOf, saveWords, wordsSent } from '../ui/opinion';
import type { StepAct } from '../../shared/decisionParts';
import type { DraftAct } from '../../shared/opinion';

/** What answers a decision, wholly or one of its questions; `rec` takes every recommendation left. */
const answers = (a: string, el: HTMLElement) => ['answer', 'answer-custom', 'dec-pick', 'dec-send'].includes(a) || (a === 'dec-part' && el.dataset.v === 'rec');

/**
 * Sends what is in a decision's text field: its answer with the option marked for it, or that of the question it
 * belongs to (data-q), which goes on to the next one. With nothing to send the focus goes to the field.
 */
async function answerCustom(field: HTMLTextAreaElement) {
  // A second Enter or click before the card goes sends nothing more.
  if (field.readOnly) return;
  const { id = '', q, opinion } = field.dataset;
  const text = field.value.trim();
  if (!opinion && !text) { field.focus(); return; }
  field.readOnly = true;
  // The card stays for its next question.
  if (q === undefined && field.closest('[data-dec]')) ui.decAnswered = { id, at: Date.now() };
  // Main has the words as a draft first, so one that fails loses nothing.
  if (opinion) saveWords();
  const r = q !== undefined ? await tryCall<boolean>('decision:step', id, { act: 'say', q: Number(q), text })
    : opinion ? await tryCall<boolean>('decision:words', id, text) : await tryCall('decision:answer', id, text);
  field.readOnly = false;
  if (!r.ok) toast(r.error, true);
  // Main knows of a mark made a moment ago, and says when there is neither that nor a word.
  else if (opinion && r.v) wordsSent(id, q);
  else if (opinion) field.focus();
}

/** Sends every answer of a card with several questions, and the note written on its summary. */
async function sendParts(el: HTMLElement, id: string) {
  const card = el.closest('.dec');
  saveWords();
  // The inbox moves its focus to the next card; a card under a Today row gives it back to its row.
  const inRow = el.closest<HTMLElement>('.tdy-card-in');
  if (!inRow) ui.decAnswered = { id, at: Date.now() };
  card?.querySelectorAll('button').forEach((b) => (b.disabled = true));
  const r = await tryCall('decision:send', id);
  if (r.ok) return;
  inRow?.querySelectorAll('button').forEach((b) => { b.disabled = false; });
  toast(r.error, true);
  ui.decAnswered = null;
  forgetChatTray();
  renderChatTray();
}

/** A step of a card, kept in main after the words written so far. */
async function step(id: string, act: StepAct | DraftAct) {
  saveWords();
  const r = await tryCall('decision:step', id, act);
  if (!r.ok) toast(r.error, true);
}

/**
 * An option pressed while the user writes on its card is only marked (or no longer), and the focus goes to the words
 * (T-0682). True when the press is over with that.
 */
function marked(el: HTMLElement, id: string, e: Event): boolean {
  const press = pressOf(el, e);
  if (press === 'go') return false;
  if (press === 'none') return true;
  const label = press === 'mark' ? el.dataset.val ?? '' : null;
  const q = el.dataset.q;
  void step(id, q === undefined ? { act: 'mark', label } : { act: 'pick', q: Number(q), label, stay: true });
  if (el.closest('#dlg')) closeShot();
  focusWords(id, el);
  return true;
}

export async function decisionsAct(a: string, el: HTMLElement, e: Event, pass: () => void) {
  const id = el.dataset.id ?? '';
  // Every answer by mouse or keyboard comes through here: a card just shown takes none yet (T-0629).
  if (answers(a, el) && answerDropped(el, e)) return;
  switch (a) {
    case 'dec-as-message': if (id) { ui.decAsMessage.add(id); renderComposerDecision(); $('#ws-input').focus(); } break;
    case 'dec-answer-it': if (id) { ui.decAsMessage.delete(id); renderComposerDecision(); $('#ws-input').focus(); } break;
    case 'next-waiting': goWaiting(1); break;
    // The pager of the Dispatcher's decision tray (T-0254).
    case 'dec-step': goWaiting(el.dataset.v === '-1' ? -1 : 1); break;
    case 'goto-decision': {
      // In the view of the Worker that asks, its own panel shows the card.
      const here = ui.view === 'worker' && ui.wOpen && !!document.getElementById(`wdec-${id}`);
      if (!here) {
        // The card is in the tray over the Dispatcher's composer.
        go({ view: 'chat' });
        renderChatTray();
        // The card becomes the selected one and takes the focus, so its keys work at once.
        markDecision(id);
        const card = decisionCard(id);
        card?.focus({ preventScroll: true });
        card?.scrollIntoView({ block: 'nearest' });
      }
      const at = document.getElementById(`${here ? 'wdec' : 'dec'}-${id}`);
      cardReached(at);
      flashCard(at);
      break;
    }
    case 'answer': {
      if (marked(el, id, e)) break;
      // The viewer's button answers for its card (T-0366): the card's buttons go off as if pressed there, and the
      // viewer closes once the answer is taken.
      const inDlg = !!el.closest('#dlg');
      const cards = inDlg ? [...document.querySelectorAll<HTMLElement>(`#dec-${CSS.escape(id)}, #wdec-${CSS.escape(id)}, #tdec-${CSS.escape(id)}`), el] : [el.closest<HTMLElement>('.dec')];
      if (el.closest('[data-dec]') || (inDlg && document.querySelector(`[data-dec="${CSS.escape(id)}"]`))) ui.decAnswered = { id, at: Date.now() };
      for (const c of cards) (c?.matches('button') ? [c] : [...c?.querySelectorAll('button') ?? []]).forEach((b) => ((b as HTMLButtonElement).disabled = true));
      const r = await tryCall('decision:answer', id, el.dataset.val);
      if (r.ok && inDlg) closeShot();
      if (!r.ok) {
        (el as HTMLButtonElement).disabled = false;
        // Under a Today row the card is not drawn again by a tray: its buttons go back on here (T-0581).
        for (const c of cards) if (c?.closest('.tdy-card-in')) c.querySelectorAll('button').forEach((b) => { b.disabled = false; });
        toast(r.error, true);
        // The card is drawn again with its buttons on: its html is what the trays last drew, so they forget it (T-0323).
        if (ui.decAnswered?.id === id) ui.decAnswered = null;
        forgetChatTray();
        forgetWsTray();
        renderChatInspector();
        renderChatTray();
        renderComposerDecision();
      }
      break;
    }
    // A card with several questions (T-0500): a pick or a move is kept in main, and send answers every question.
    case 'dec-pick': if (!marked(el, id, e)) await step(id, { act: 'pick', q: Number(el.dataset.q), label: el.dataset.val ?? '' }); break;
    case 'dec-part': {
      const v = el.dataset.v ?? '';
      await step(id, v.startsWith('go:') ? { act: 'go', step: Number(v.slice(3)) } : { act: v as 'back' | 'next' | 'rec' });
      break;
    }
    case 'dec-send': await sendParts(el, id); break;
    case 'answer-custom': {
      const field = el.closest('.reply')?.querySelector<HTMLTextAreaElement>('textarea');
      if (field?.dataset.note !== undefined && field.value.trim()) await sendParts(el, id);
      else if (field) await answerCustom(field);
      break;
    }
    case 'plan-toggle': {
      if (!ui.planOpen.delete(id)) ui.planOpen.add(id);
      // A card in the tray over the composer is drawn with it, not with the right sidebar (T-0254); a Worker's tray too.
      const box = el.closest<HTMLElement>('#chat-tray, #ws-tray, #chat-ins, .tdy-card-in');
      renderChatInspector();
      renderChatTray();
      renderComposerDecision();
      if (ui.view === 'today') renderToday();
      // The focus stays on the button pressed, not on the same card's in another tray.
      (box ?? document).querySelector<HTMLButtonElement>(`[data-action="plan-toggle"][data-id="${CSS.escape(id)}"]`)?.focus();
      break;
    }
    case 'dec-open': markDecision(id); decisionCard(id)?.focus(); break;
    case 'dec-fold': {
      // In place, without a redraw: the card's details, its whole command, or its text field (then focused).
      const fold = el.dataset.fold ?? '';
      const key = `${fold}:${id}`;
      const own = fold === 'reply' ? el.closest('.dec')?.querySelector<HTMLTextAreaElement>(':scope > .reply textarea') : null;
      // Words on it are not folded away: they would go with the card unseen.
      if (own?.dataset.opinion && own.value.trim()) { own.focus(); break; }
      const kept = !ui.decOpen.delete(key);
      if (kept) ui.decOpen.add(key);
      // A plan's risk list starts open, so its key is kept while it is folded away.
      const open = fold === 'risk' ? !kept : kept;
      el.setAttribute('aria-expanded', String(open));
      const card = el.closest('.dec');
      if (fold === 'risk') { const list = card?.querySelector<HTMLElement>(':scope > .pb-risks'); if (list) list.hidden = !open; }
      if (fold === 'steps') el.closest('ol')?.setAttribute('data-open', String(open));
      // One step of a structured plan: its files, change, reason and test under its row.
      if (/^step\d+$/.test(fold)) {
        const det = document.getElementById(el.getAttribute('aria-controls') ?? '');
        if (det) det.hidden = !open;
        el.closest('li')?.classList.toggle('on', open);
      }
      if (fold === 'more') {
        card?.classList.toggle('open', open);
        const more = card?.querySelector<HTMLElement>(':scope > .more'); if (more) more.hidden = !open;
      }
      if (fold === 'cmd') card?.querySelector(':scope > .cmd')?.classList.toggle('open', open);
      // The question's other refs (T-0366): they take the "+N" chip's place, the focus on the first of them.
      if (fold === 'refs') {
        const hid = [...el.parentElement?.querySelectorAll<HTMLElement>('.fchip[hidden]') ?? []];
        hid.forEach((c) => { c.hidden = false; });
        el.remove();
        hid[0]?.focus();
      }
      if (fold === 'reply') {
        const reply = card?.querySelector<HTMLElement>(':scope > .reply');
        if (reply) { reply.hidden = !open; if (open) own?.focus(); }
      }
      break;
    }
    case 'dec-view': { const d = S?.decisions.find((x) => x.id === id); if (d) openOptionShots(d, el.dataset.val ?? ''); break; }
    // Another module's action: said before the first await, so act() goes on in the same step.
    default: pass();
  }
}

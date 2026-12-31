// What the chat's controls do: replies, shell runs, code blocks, the composer's chips and the context meter.
import { hasSpend } from '../../shared/spend';
import { POP_GAP } from '../../shared/menu';
import { Box, chatAll, olderChat, renderChat, rootEl, renderChips, spendHtml } from '../ui/chat';
import { lineAnchor, quotedScope } from '../ui/handouts';
import { cardEl } from '../ui/cardHold';
import { leaveRerun } from '../ui/rerun';
import { MENU_SEP, menuHead, mrow } from '../ui/popup';
import { pickShellFolder, pickShellTo, toggleShellAsk } from '../ui/shell';
import { $, call, renderReply, S, setSendErr, t, toast, tryCall, ui } from '../ui/core';
import { dropMentionChip, openMentionChips } from '../ui/mentions';
import { go } from '../ui/history';
import { jumpToChat } from '../ui/palette';
import { diffAction, foldCode } from '../ui/chatDiff';
import { copyText } from '../ui/copy';
import { dropPreset } from '../ui/slash';
import { openSkills } from '../ui/skills';
import { pressSuggested } from '../ui/suggested';
import { askClearContext, olderLog } from '../ui/workers';
import { flashCard } from '../ui/goto';
import { closeCtxMenu, openCtxMenu } from '../ui/ctxmenu';

export async function chatAct(a: string, el: HTMLElement, e: Event, pass: () => void) {
  const id = el.dataset.id ?? '';
  switch (a) {
    case 'reply': {
      const box = el.dataset.box === 'ws' ? 'ws' : 'chat';
      const r = { who: el.dataset.who ?? '', quote: el.dataset.quote ?? '', ...(box === 'chat' && el.dataset.task ? { task: el.dataset.task } : {}), ...(el.dataset.src ? { src: el.dataset.src } : {}) };
      if (box === 'ws') ui.reply.ws = { ...r, wid: ui.wSel ?? '' }; else ui.reply.chat = r;
      renderReply(box);
      $(box === 'chat' ? '#chat-input' : '#ws-input').focus();
      break;
    }
    case 'suggested': void pressSuggested(el, renderChat); break;
    case 'shell-cwd': pickShellFolder(el); break;
    case 'shell-ask': toggleShellAsk(); break;
    case 'shell-to': pickShellTo(el); break;
    case 'shell-stop': (el as HTMLButtonElement).disabled = true; void tryCall('shell:stop', id); break;
    case 'shell-fold': if (!ui.shellOpen.delete(id)) ui.shellOpen.add(id); renderChat(true); break;
    case 'shell-copy': {
      const r = S?.chat.find((c) => c.id === id)?.shell;
      if (r) void copyText(el, `$ ${r.cmd}\n${r.out}`);
      break;
    }
    // A reported patch opened in its result card, and a long diff block folded (ui/chatDiff.ts, T-0367).
    case 'cdiff': case 'cdiff-file': case 'cdiff-big': case 'cdiff-all': diffAction(a, el); break;
    case 'code-fold': foldCode(el); break;
    case 'code-copy': {
      const pre = el.closest('.code')?.querySelector('pre');
      if (pre) void copyText(el, pre.textContent ?? '', pre);
      break;
    }
    case 'shell-again': {
      const r = S?.chat.find((c) => c.id === id)?.shell;
      if (r) void tryCall('shell:run', r.cmd, r.repo || null, r.worktree ?? null).then((x) => { if (!x.ok) toast(x.error, true); });
      break;
    }
    case 'reply-cancel': {
      const box = el.dataset.box === 'ws' ? 'ws' : 'chat';
      if (box === 'chat') leaveRerun();
      ui.reply[box] = null;
      renderReply(box);
      $(box === 'chat' ? '#chat-input' : '#ws-input').focus();
      break;
    }
    case 'preset-x': dropPreset(el.dataset.v ?? '', el.dataset.box === 'ws' ? 'ws' : 'chat'); break;
    case 'skills-open': openSkills(); break;
    case 'mention-x': dropMentionChip(el.dataset.box as Box, Number(el.dataset.i)); break;
    case 'mention-more': openMentionChips(el.dataset.box as Box); break;
    case 'send-err-x': { const box = el.dataset.box === 'ws' ? 'ws' : 'chat'; setSendErr(box, ''); $(box === 'chat' ? '#chat-input' : '#ws-input').focus(); break; }
    case 'open-chat': if (id && (await jumpToChat(id)) === false) toast(t('auto.runGone')); break;
    case 'cmp-changes': if (id) go({ view: 'worker', wSel: id, wOpen: true, wTab: 'changes' }); break;
    case 'cmp-pick': (el as HTMLButtonElement).disabled = true; await call('compare:pick', id); break;
    case 'ctx-menu': {
      const menu = $('#ctxmenu');
      if (!menu.hidden && menu.dataset.for === 'ctx') { menu.hidden = true; break; }
      menu.dataset.for = 'ctx';
      const spent = hasSpend(S!.dispatcher.spend) ? menuHead(t('spend.dispatcher'), spendHtml(S!.dispatcher.spend)) : '';
      // With no context there is nothing to compact or to start again: only what was spent is left to show.
      const items = S!.dispatcher.contextTokens ? mrow({ label: t('ctx.compact'), icon: 's-box', action: 'ctx-compact' }) + mrow({ label: `${t('ctx.clear')}…`, icon: 's-plus', action: 'ctx-clear' }) : '';
      menu.innerHTML = `${spent}${spent && items ? MENU_SEP : ''}${items}`;
      // Above the composer the meter sits in and its decision tray (as the "/" list), its right edge on the meter's.
      const r = el.getBoundingClientRect(), form = el.closest<HTMLElement>('.composer');
      const top = form ? form.getBoundingClientRect().top - (parseFloat(form.parentElement?.style.getPropertyValue('--tray-at') ?? '') || 0) : r.top;
      openCtxMenu((w) => r.right - w, (h) => top - h - POP_GAP, el);
      break;
    }
    case 'ctx-compact': closeCtxMenu(); await call('dispatcher:compact'); break;
    case 'ctx-clear':
      // The Dispatcher's context is gone for good: ask first (B2). The meter has the focus again, for the dialog to
      // give back.
      closeCtxMenu(true);
      askClearContext();
      break;
    case 'chat-stop': {
      const b = el as HTMLButtonElement;
      b.disabled = true;
      void Promise.resolve(call('chat:stop')).finally(() => { b.disabled = false; });
      break;
    }
    case 'chat-start': {
      // A start fills the composer for the user to finish; it is not sent.
      const input = $<HTMLTextAreaElement>('#chat-input');
      input.value = `${el.dataset.text ?? ''}: `;
      input.dispatchEvent(new Event('input'));
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
      break;
    }
    // A reply's tag or line: back to the message it answers, which flashes once.
    case 'reply-root': {
      const at = rootEl(id);
      if (at) flashCard(at); else toast(t('reply.gone'));
      break;
    }
    // A quote at the top of a reply: back to the message it quotes, the nearest one above with those words.
    case 'goto-quote': {
      const th = el.closest('.thread');
      const src = [...(th?.querySelectorAll<HTMLElement>('[data-action="reply"]') ?? [])]
        .filter((b) => b.dataset.who === el.dataset.who && b.dataset.quote === el.dataset.quote && b.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).pop();
      const msg = src?.closest<HTMLElement>('.attach') ?? src?.closest('.bline')?.querySelector<HTMLElement>('.bub') ?? null;
      if (msg) { flashCard(msg); break; }
      // A task's scope is in the task's row, not a message of its own.
      const line = th?.id === 'chat-thread' ? quotedScope(chatAll(), el.dataset.quote ?? '') : null;
      if (!line) { toast(t('reply.gone')); break; }
      const at = lineAnchor(chatAll(), line, $('#chat-thread')).msg;
      renderChat();
      const card = () => th!.querySelector<HTMLElement>(`[data-msg="${CSS.escape(at)}"]`);
      // The card starts above the page shown: the chat from there on.
      if (!card() && (await jumpToChat(line)) === null) break;
      const to = card();
      if (to) flashCard(to); else toast(t('reply.gone'));
      break;
    }
    case 'evs-fold': {
      if (!ui.evOpen.delete(id)) ui.evOpen.add(id);
      renderChat();
      document.querySelector<HTMLElement>(`.evs-h[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
      break;
    }
    case 'hand-fold': {
      if (!ui.handToggled.delete(id)) ui.handToggled.add(id);
      renderChat();
      document.querySelector<HTMLElement>(`.hand-h[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
      break;
    }
    // The mark where a request's card went down from: to the card.
    case 'hand-go': {
      const card = cardEl($('#chat-thread'), id);
      if (!card) break;
      flashCard(card);
      card.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
      break;
    }
    // The scope of a task in its row of the request's card.
    case 'scope-fold': {
      if (!ui.scopeOpen.delete(id)) ui.scopeOpen.add(id);
      renderChat();
      break;
    }
    case 'unattach': {
      const box = el.dataset.box as Box;
      ui.attach[box].splice(Number(el.dataset.i), 1);
      renderChips(box);
      break;
    }
    case 'page-older': if (el.dataset.v === 'chat') void olderChat(); else if (ui.wSel) void olderLog(ui.wSel); break;
    // Another module's action: said before the first await, so act() goes on in the same step.
    default: pass();
  }
}

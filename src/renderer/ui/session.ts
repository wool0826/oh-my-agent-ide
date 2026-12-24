// The session kept across restarts (5A): the screen and the drafts of both composers.
import { DISPATCHER_DRAFT, parseDraft } from '../../shared/drafts';
import { readReply } from '../../shared/reply';
import { restoreScreen } from '../../shared/history';
import { renderChips } from './chat';
import { $, ide, renderReply, S, ui, worker } from './core';
import type { Mention } from '../../shared/types';
import { drawComposerChips } from './mentions';
import { screen, show } from './history';
import { autosize, wsDrafts } from './composer';

/** The screen and the drafts as the next start opens them (5A), with what the composers on screen hold now. */
function sessionNow() {
  const shown: Record<string, { text: string; files: string[]; reply: unknown; mentions: Mention[] }> = {
    [DISPATCHER_DRAFT]: { text: $<HTMLTextAreaElement>('#chat-input').value, files: ui.attach.chat, reply: ui.reply.chat, mentions: ui.mentions.chat },
  };
  if (ui.wSel) shown[ui.wSel] = { text: $<HTMLTextAreaElement>('#ws-input').value, files: ui.attach.ws, reply: ui.reply.ws, mentions: ui.mentions.ws };
  return { screen: screen(), drafts: wsDrafts.saved(shown as Parameters<typeof wsDrafts.saved>[0]) };
}

let sessionKept = '';
/** Sends the session to main when it changed since it was last sent; main writes it with the state. */
export function keepSession() {
  if (!S) return;
  const s = sessionNow();
  const json = JSON.stringify(s);
  if (json === sessionKept) return;
  sessionKept = json;
  ide.call('session:save', s).catch(() => { sessionKept = ''; });
}

/**
 * At launch: the last run's drafts go back into their composers and its screen comes back (5A). A Worker that is gone
 * loses its draft and is deselected; an archived one opens as it was.
 */
export async function restoreSession() {
  const saved = await ide.call<{ screen?: unknown; drafts?: Record<string, unknown> } | null>('session:get').catch(() => null);
  if (!S || !saved) return;
  const wsReply = (r: unknown) => {
    const x = readReply(r);
    const wid = (r as { wid?: unknown }).wid;
    return x && typeof wid === 'string' ? { ...x, wid } : null;
  };
  wsDrafts.load(saved.drafts, (id) => id !== DISPATCHER_DRAFT && !!worker(id), wsReply);
  const chat = parseDraft(saved.drafts?.[DISPATCHER_DRAFT], readReply);
  const input = $<HTMLTextAreaElement>('#chat-input');
  if (chat && !input.value) {
    input.value = chat.text;
    ui.attach.chat = chat.files;
    ui.reply.chat = chat.reply;
    ui.mentions.chat = chat.mentions ?? [];
    renderReply('chat');
    renderChips('chat');
    drawComposerChips('chat');
    autosize(input);
  }
  const to = restoreScreen(saved.screen, { worker: (id) => !!worker(id), repo: (name) => !!S?.repos.some((r) => r.name === name), archived: (id) => worker(id)?.status === 'archived' });
  if (to) show(to, { ...screen(), wSel: null });
  sessionKept = JSON.stringify(sessionNow());
}

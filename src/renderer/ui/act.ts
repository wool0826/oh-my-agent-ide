// What a control does: every press on a [data-action] element comes here, and goes on to the module of its view
// (src/renderer/actions/, handed out by shared/actions.ts). app.ts names those modules at start-up.
import { handOver, type Handler } from '../../shared/actions';
import { showsInRightSidebar } from '../../shared/viewTabs';
import { ui } from './core';
import { voiceAction } from './voiceSettings';
import { mascotAction } from './mascotSettings';
import { openSettings } from './settings';
import { telegramAction } from './telegram';
import { ollamaAction } from './ollama';
import { togglePanel } from './sidebar';

/** A view's actions (actions/<view>.ts). */
export type ActHandler = Handler<HTMLElement, Event>;

let handlers: readonly ActHandler[] = [];

/** The views' handlers, in the order they are asked. Set once, before start-up. */
export function setHandlers(list: readonly ActHandler[]) {
  handlers = list;
}

export async function act(el: HTMLElement, e: Event) {
  const a = el.dataset.action!;
  // A row whose item shows in the right sidebar opens it when folded (T-0369).
  if (showsInRightSidebar(a) && ui.insMin) togglePanel('ins');
  if (a.startsWith('tg-') && await telegramAction(a, el, () => openSettings())) return;
  if (a.startsWith('voice-') && voiceAction(a, el)) return;
  if (a.startsWith('acc-ollama-') && await ollamaAction(a, el, () => openSettings())) return;
  if (a.startsWith('msc-') && await mascotAction(a, el)) return;
  await handOver(handlers, a, el, e);
}

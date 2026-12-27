// What a loop's card in the sidebar and its start card do (T-0687).
import { POP_GAP } from '../../shared/menu';
import { $, call } from '../ui/core';
import { closeCtxMenu, openLoopMenu } from '../ui/ctxmenu';
import { pickLoopRepo } from '../ui/loopCard';
import { gotoDecision } from '../ui/goto';
import { foldRound } from '../ui/loops';
import { renderSidebar } from '../ui/sidebar';

export async function loopsAct(a: string, el: HTMLElement, e: Event, pass: () => void) {
  const id = el.dataset.id ?? '';
  switch (a) {
    case 'loop-repo': pickLoopRepo(el); break;
    case 'loop-round': foldRound(id, el.dataset.v ?? ''); renderSidebar(); break;
    case 'loop-pause': await call('loop:pause', id); break;
    case 'loop-resume': await call('loop:resume', id); break;
    case 'loop-stop': {
      const menu = $('#ctxmenu');
      if (!menu.hidden && menu.dataset.for === `loop:${id}`) { closeCtxMenu(true); break; }
      const r = el.getBoundingClientRect();
      openLoopMenu(id, (w) => r.right - w, r.bottom + POP_GAP, el);
      el.setAttribute('aria-expanded', 'true');
      break;
    }
    case 'loop-stop-at': await call('loop:stop', id, el.dataset.v); break;
    // The same steps again: a new start card, whose limits are to be set.
    case 'loop-again': { const card = await call('loop:again', id); if (card) gotoDecision(card); break; }
    case 'loop-hide': await call('loop:hide', id); break;
    default: pass();
  }
}

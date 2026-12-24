// What the dock under the chat does: the side question and the terminal with its tabs.
import { POP_GAP } from '../../shared/menu';
import { renderChat } from '../ui/chat';
import { mrow } from '../ui/popup';
import { $, call, esc, tryCall, ui } from '../ui/core';
import { hideTerm, newTermTab, openTerm, pickTermFolder, renderTerm, toggleTerm } from '../ui/terminal';
import { clearPty, closeTab, closeTermFind, openTermFind, pty, ptyOn, restartTab, selectTab, termFindStep } from '../ui/xterm';
import { closeSide, minimiseSide, openSide, pickSideFolder, pickSideModel, sideToDispatcher, sideToMemo, sq, toggleSide } from '../ui/side';
import { openCtxMenu } from '../ui/ctxmenu';

export async function dockAct(a: string, el: HTMLElement, e: Event, pass: () => void) {
  const id = el.dataset.id ?? '';
  switch (a) {
    case 'sq-toggle': toggleSide(); break;
    // The side terminal (ui/terminal.ts).
    case 'tm-toggle': toggleTerm(); break;
    // The dock under the chat (ui/dock.ts): its tabs, and putting it away.
    case 'dock-tab': if (el.dataset.v === 'sq') openSide(); else openTerm(); break;
    case 'dock-hide': if (sq.open) minimiseSide(); else hideTerm(); break;
    // A stretch of stderr opened past its first line, or folded back (G2): in the chat's runs and the terminal's.
    case 'out-err': {
      const k = el.dataset.k ?? '';
      if (!ui.errOpen.delete(k)) ui.errOpen.add(k);
      renderChat(true);
      renderTerm();
      document.querySelector<HTMLElement>(`[data-action="out-err"][data-k="${CSS.escape(k)}"]`)?.focus({ preventScroll: true });
      break;
    }
    case 'tm-clear': if (ptyOn()) clearPty(); else { await call('term:clear'); $('#tm-input').focus(); } break;
    // The real terminal's tabs (ui/xterm.ts).
    case 'pty-new': void newTermTab(id); break;
    case 'pty-shells': {
      const menu = $('#ctxmenu');
      if (!menu.hidden && menu.dataset.for === 'pty') { menu.hidden = true; break; }
      menu.dataset.for = 'pty';
      menu.innerHTML = pty.shells.map((s) => mrow({ label: s.name, icon: 's-term', action: 'pty-new', attrs: ` data-id="${esc(s.id)}"`, close: true })).join('');
      // Below the button, its left edge on the button's.
      const r = el.getBoundingClientRect();
      openCtxMenu(r.left, r.bottom + POP_GAP, el);
      break;
    }
    case 'pty-tab': selectTab(id); break;
    case 'pty-close': void closeTab(id); break;
    case 'pty-restart': void restartTab(id); break;
    case 'tm-find': openTermFind(); break;
    case 'tm-find-prev': termFindStep(-1); break;
    case 'tm-find-next': termFindStep(1); break;
    case 'tm-find-close': closeTermFind(); break;
    case 'tm-stop': (el as HTMLButtonElement).disabled = true; void tryCall('term:stop', id); break;
    case 'tm-cwd': pickTermFolder(el); break;
    case 'sq-close': void closeSide(); break;
    case 'sq-model': pickSideModel(el); break;
    case 'sq-folder': pickSideFolder(el); break;
    case 'sq-to-dispatcher': sideToDispatcher(); break;
    case 'sq-memo': void sideToMemo(); break;
    // Another module's action: said before the first await, so act() goes on in the same step.
    default: pass();
  }
}

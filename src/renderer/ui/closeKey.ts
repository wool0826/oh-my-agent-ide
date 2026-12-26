// Ctrl/Cmd+W in the window: closes the top layer, or the part with the focus (shared/closeKey.ts).
import { closeAction, type CloseWhere } from '../../shared/closeKey';
import { ptyLabel } from '../../shared/pty';
import { closeLayer, layerShown } from './close';
import { $, esc, t, ui } from './core';
import { dock } from './dock';
import { focusComposer } from './goto';
import { minimiseSide } from './side';
import { closeDrawer, togglePanel } from './sidebar';
import { closePaneOf, panesShown } from './split';
import { hideTerm } from './terminal';
import { askConfirm } from './workers';
import { closeTab, pty, ptyOn } from './xterm';

/** Where the focus is, for Ctrl/Cmd+W (shared/closeKey.ts). */
function closeWhere(el: Element | null): CloseWhere {
  if (el?.closest('#dock')) return dock.tab === 'sq' ? 'side' : dock.tab === 'tm' ? 'terminal' : 'other';
  // The right sidebar and its rail, while its panel shows.
  if (el?.closest('.inspector, #ins-rail') && !ui.insMin) return 'inspector';
  if (el?.closest('#wk-pair')) return 'pair';
  if (el?.closest('#wk-session')) return 'session';
  return 'other';
}

/** Ctrl/Cmd+W: closes the closable part with the focus (T-0313); the keys then go to the composer. */
export function closeFocused() {
  const tab = pty.view.tabs.find((x) => x.id === pty.active);
  const a = closeAction({
    layer: layerShown(),
    where: closeWhere(document.activeElement),
    split: panesShown(),
    tabs: ptyOn() ? pty.view.tabs.length : 0,
    tabLive: !!tab?.live,
  });
  switch (a.do) {
    case 'layer': closeLayer(); return;
    case 'side': minimiseSide(); return;
    case 'terminal': hideTerm(); return;
    case 'tab':
      if (!tab) return;
      if (a.ask) {
        askConfirm({ title: t('term.closeAsk', { name: ptyLabel(tab) }), body: `<p>${esc(t('term.closeAskBody'))}</p>`, ok: t('term.stopClose'), action: 'pty-close', id: tab.id });
        return;
      }
      void closeTab(tab.id, true);
      return;
    case 'inspector':
      if (!closeDrawer(false)) { if (!ui.insMin) togglePanel('ins'); }
      focusComposer();
      return;
    case 'split':
      closePaneOf(a.close);
      $<HTMLTextAreaElement>('#ws-input').focus({ preventScroll: true });
      return;
    default:
  }
}

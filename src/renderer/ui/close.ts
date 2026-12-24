// What Escape and Ctrl/Cmd+W close: the top layer over the window, or the part with the focus (shared/closeKey.ts).
import { closeAction, type CloseWhere } from '../../shared/closeKey';
import { ptyLabel } from '../../shared/pty';
import { closeShortcuts, shortcutsOpen } from './shortcuts';
import { botDlgOpen, closeBotDialog } from './bots';
import { closeShot, shotOpen } from './shotview';
import { colorPickOpen, escColorPick } from './colorPick';
import { closePop, pop } from './controls';
import { closeCpop, cpopOpen } from './cpop';
import { $, esc, t, ui } from './core';
import { closeFind, findOpen } from './find';
import { closePalette, cmdk } from './palette';
import { closeSettings, closeSettingsAsk, openSettings } from './settings';
import { closeAwayPop, popOpen as awayPopOpen } from './away';
import { closePaneOf, panesShown } from './split';
import { closePublish, publishOpen } from './exportMd';
import { closeSkillPr, skillPrOpen } from './skillPr';
import { closeDrawer, hideUsagePop, togglePanel, usagePop } from './sidebar';
import { dock } from './dock';
import { hideTerm } from './terminal';
import { closeTab, pty, ptyOn } from './xterm';
import { minimiseSide } from './side';
import { renderCancelDialog, renderConfirmDialog } from './workers';
import { hideResPop, resPopOpen } from './resources';
import { focusComposer } from './goto';
import { closeCtxMenu } from './ctxmenu';

/** Closes the top layer, as Escape does: a popover or menu, the palette, a dialog, the Settings sheet, the find bar.
 *  `byClose` is Ctrl/Cmd+W: the colour picker is part of what it closes, not a layer of its own (T-0323). */
export function closeLayer(byClose = false): boolean {
  if (cmdk.open) { closePalette(); return true; }
  if (!byClose && colorPickOpen()) { escColorPick(); return true; }
  if (pop.el) { closePop(true); return true; }
  if (awayPopOpen()) { closeAwayPop(true); return true; }
  if (resPopOpen()) { hideResPop(true); return true; }
  const box = (['chat', 'ws'] as const).find((b) => cpopOpen(b));
  if (box) { closeCpop(box); return true; }
  if (shortcutsOpen()) { closeShortcuts(); return true; }
  if (publishOpen()) { closePublish(); return true; }
  if (botDlgOpen()) { closeBotDialog(); return true; }
  if (skillPrOpen()) { closeSkillPr(); return true; }
  if (shotOpen()) { closeShot(); return true; }
  if (!$('#ctxmenu').hidden) { closeCtxMenu(true); return true; }
  if (ui.cancelAsk) { ui.cancelAsk = null; renderCancelDialog(); return true; }
  if (ui.confirmAsk) { ui.confirmAsk = null; renderConfirmDialog(); return true; }
  if (usagePop.shown) {
    // From inside the popover, the focus goes back to the rings without opening it again.
    // Opened with the warning chip, it goes back to the chip.
    const back = usagePop.pinned && !$('#usage-warn').hidden ? $('#usage-warn') : $('#usage');
    if ($('#usage-pop').contains(document.activeElement)) { usagePop.quiet = true; back.focus(); usagePop.quiet = false; }
    hideUsagePop();
    return true;
  }
  if (ui.settingsShown && (ui.accRemove || ui.accMenu || ui.accRename)) { ui.accRemove = ui.accMenu = ui.accRename = null; openSettings(); return true; }
  if (ui.settingsShown && closeSettingsAsk()) return true;
  if (ui.settingsShown) { closeSettings(); return true; }
  if (findOpen()) { closeFind(); return true; }
  return false;
}

/** A layer is open over the window (closeLayer would close one). */
export function layerShown() {
  return cmdk.open || !!pop.el || awayPopOpen() || cpopOpen('chat') || cpopOpen('ws') || !$('#dlg').hidden || !$('#ctxmenu').hidden || usagePop.shown || ui.settingsShown || findOpen();
}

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
    case 'layer': closeLayer(true); return;
    case 'side': minimiseSide(); return;
    case 'terminal': hideTerm(); return;
    case 'tab':
      if (!tab) return;
      if (a.ask) {
        ui.confirmAsk = { title: t('term.closeAsk', { name: ptyLabel(tab) }), body: `<p>${esc(t('term.closeAskBody'))}</p>`, ok: t('term.stopClose'), action: 'pty-close', id: tab.id };
        renderConfirmDialog();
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

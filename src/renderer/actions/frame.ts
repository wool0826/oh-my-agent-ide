// What the controls of the window's frame do: the view tabs, both sidebars' buttons, the strip (sleep, Away mode, the
// palette, find), links, "Show more" and the confirm dialog.
import { type View } from '../../shared/history';
import type { EditCmd } from '../../shared/editMenu';
import { doEdit } from '../ui/editMenu';
import { renderChatInspector, setAway } from '../ui/chat';
import { closeShortcuts } from '../ui/shortcuts';
import { call, Pane, S, shownOf, t, toast, ui } from '../ui/core';
import type { SideSec } from '../../shared/sideRail';
import { go } from '../ui/history';
import { searchMem } from '../ui/memory';
import { closeFind, stepFind } from '../ui/find';
import { closePalette, openPalette, runPalette } from '../ui/palette';
import { openSettings } from '../ui/settings';
import { setSleep } from '../ui/sleep';
import { awaySeen, setAwayHours, setAwayRule, toggleAwayPop } from '../ui/away';
import type { AwayChoice } from '../../shared/awayMode';
import { jumpTo, togglePanel } from '../ui/sidebar';
import { stepStrip } from '../ui/strip';
import { lastPress, selectionMark } from '../ui/press';
import { opensLink } from '../../shared/linkClick';
import { closeConfirm, confirmOk } from '../ui/workers';
import { renderAll } from '../ui/draw';

export async function frameAct(a: string, el: HTMLElement, e: Event, pass: () => void) {
  switch (a) {
    case 'view': go({ view: el.dataset.v as View }); break;
    case 'open-settings': openSettings(el.dataset.v as Pane | undefined); break;
    case 'side-toggle': togglePanel('side'); break;
    case 'side-jump': jumpTo(el.dataset.v as SideSec); break;
    case 'ins-toggle': togglePanel('ins'); break;
    case 'sleep-toggle': await setSleep(!S?.sleep?.armed); break;
    // Away mode (T-0316): the strip's toggle opens its popover; the length and each rule's setting are set there.
    case 'away-pop': toggleAwayPop(); break;
    case 'away-hours': await setAwayHours(Number(el.dataset.v)); break;
    case 'away-rule': await setAwayRule(el.dataset.rule ?? '', el.dataset.v as AwayChoice); break;
    case 'away-seen': await awaySeen(); break;
    case 'away-dismiss': setAway(null); renderChatInspector(); break;
    case 'cmdk-open': openPalette(); break;
    case 'cmdk-close': closePalette(); break;
    case 'find-prev': stepFind(-1); break;
    case 'find-next': stepFind(1); break;
    case 'find-close': closeFind(); break;
    case 'cmdk-run': runPalette(Number(el.dataset.i)); break;
    case 'open-url': e.preventDefault();
      // A drag that selected the link's words copies them and opens nothing; words selected before never stop it
      // (shared/linkClick.ts). The keyboard and the link's menu open it as they are.
      if (e instanceof MouseEvent && e.detail > 0 && !opensLink(lastPress(), { ...selectionMark(), x: e.clientX, y: e.clientY })) break;
      getSelection()?.removeAllRanges();
      await call('open:external', el.dataset.href); break;
    case 'edit-do': await doEdit(el.dataset.v as EditCmd); break;
    case 'copy-url': await navigator.clipboard.writeText(el.dataset.href ?? '').then(() => toast(t('sel.copied')), () => toast(t('copy.failed'), true)); break;
    case 'page-more': {
      // A "Show more" button (moreBtn): the next page of its list. Focus moves to the button that replaces it,
      // below the new items, without scrolling there, so the list stays where the new items start.
      const key = el.dataset.page ?? '';
      if (key === 'mem-hits') await searchMem(ui.memQ, ui.memHits?.length ?? 0);
      else {
        const n = Number(el.dataset.n) || 1;
        ui.pages.set(key, shownOf(key, n) + n);
        renderAll();
      }
      document.querySelector<HTMLElement>(`[data-action="page-more"][data-page="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
      break;
    }
    case 'confirm-dismiss': closeConfirm(); break;
    case 'keys-close': closeShortcuts(); break;
    case 'hs-step': stepStrip(el); break;
    case 'confirm-ok': await confirmOk(); break;
    // Another module's action: said before the first await, so act() goes on in the same step.
    default: pass();
  }
}

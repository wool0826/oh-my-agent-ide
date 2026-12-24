// The usage rings and their popover on the top strip: the pointer, the focus and the keys that show and hide it.
import { pop } from './controls';
import { $ } from './core';
import { hideUsagePop, hideUsageSoon, hoverUsage, showUsagePop, usageListOpen, usagePop } from './sidebar';

export function bindUsagePop() {
  const usage = $('#usage');
  usage.addEventListener('mouseover', (e) => {
    if (!usage.classList.contains('usage')) return;
    showUsagePop();
    hoverUsage((e.target as HTMLElement).closest<HTMLElement>('.uacct')?.dataset.id ?? null);
  });
  // The popover holds a refresh button and the interval: the pointer may cross to it, and the keyboard goes in with ↓.
  const upop = $('#usage-pop');
  usage.addEventListener('mouseleave', hideUsageSoon);
  upop.addEventListener('mouseenter', showUsagePop);
  upop.addEventListener('mouseleave', hideUsageSoon);
  usage.addEventListener('focus', () => { if (!usagePop.quiet && usage.matches(':focus-visible')) { showUsagePop(); usagePop.keys = true; } });
  usage.addEventListener('blur', (e) => { if (!upop.contains(e.relatedTarget as Node | null)) hideUsagePop(); });
  upop.addEventListener('focusout', (e) => {
    const to = e.relatedTarget as Node | null;
    if (to && (upop.contains(to) || to === usage || (usageListOpen() && pop.el?.contains(to)))) return;
    // The focus left with a redraw of the popover (refreshUsagePop puts it back), or went elsewhere.
    if (!to) return;
    hideUsagePop();
  });
  // A click in the popover (its refresh button, say) leaves the focus there; the pointer still closes it as it leaves.
  upop.addEventListener('pointerdown', () => { usagePop.keys = false; });
  upop.addEventListener('keydown', (e) => {
    if (usagePop.shown && e.key !== 'Escape') usagePop.keys = true;
    // The arrows open the interval's list from its chip, as they do a list box. The key stops here: the window's
    // handler would move in the list that has just opened.
    const chip = (e.target as HTMLElement).closest<HTMLElement>('.uevery');
    if (chip && !pop.el && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); e.stopPropagation(); chip.click(); }
  });
  // A press anywhere else closes it, focused or not (a press on nothing focusable moves no focus to close it with).
  document.addEventListener('pointerdown', (e) => {
    const at = e.target as Node | null;
    if (usagePop.shown && !(at && (upop.contains(at) || usage.contains(at) || $('#usage-warn').contains(at) || (usageListOpen() && pop.el?.contains(at))))) hideUsagePop();
  }, true);
  usage.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'Enter' && e.key !== ' ') return;
    if (!usage.classList.contains('usage')) return;
    e.preventDefault();
    showUsagePop();
    usagePop.keys = true;
    upop.querySelector<HTMLElement>('.ubtn:not(:disabled), .uevery')?.focus();
  });
}

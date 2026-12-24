// What the usage rings' popover, the resource chip and the Monitor view do.
import { call } from '../ui/core';
import { go } from '../ui/history';
import { pickUsageEvery, toggleUsagePin } from '../ui/sidebar';
import { loadUsage, pickUsageGroup, pickUsagePeriod } from '../ui/usageTab';
import { hideResPop, pickMonTab, pickResMetric, pickResRange, toggleResGroup, toggleResPop } from '../ui/resources';

export async function monitorAct(a: string, el: HTMLElement, e: Event, pass: () => void) {
  const id = el.dataset.id ?? '';
  switch (a) {
    // The usage warning chip (T-0180): the popover, held open; from the keyboard the focus goes into it.
    case 'usage-warn': toggleUsagePin(e instanceof MouseEvent && e.detail === 0); break;
    // The resource monitor (T-0390): the chip's popover, its way into the Monitor view, and the view's controls.
    case 'res-pop': toggleResPop(e instanceof MouseEvent && e.detail === 0); break;
    case 'res-monitor': hideResPop(); go({ view: 'monitor' }); break;
    case 'res-range': pickResRange(el.dataset.v); break;
    case 'mon-tab': pickMonTab(el.dataset.v); break;
    case 'usage-period': pickUsagePeriod(el.dataset.v); break;
    case 'usage-group': pickUsageGroup(el.dataset.v); break;
    case 'usage-retry': loadUsage(); break;
    case 'res-metric': pickResMetric(el.dataset.v); break;
    case 'res-expand': toggleResGroup(id); break;
    case 'usage-every': pickUsageEvery(el, (mins) => void call('settings:save', { usageRefreshMins: mins })); break;
    case 'usage-refresh': await call('usage:refresh'); break;
    // Another module's action: said before the first await, so act() goes on in the same step.
    default: pass();
  }
}

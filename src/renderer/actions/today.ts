// What the Today view does.
import { todayGroup, todayLoop, todayLoopDay, todayPick, todayRefresh, todayRepo, todayRetry, todayUnfold, todayStep } from '../ui/today';
import { go } from '../ui/history';

export async function todayAct(a: string, el: HTMLElement, e: Event, pass: () => void) {
  const id = el.dataset.id ?? '';
  switch (a) {
    case 'open-today': go({ view: 'today' }); break;
    case 'today-day': todayStep(el.dataset.v === 'next' ? 1 : -1); break;
    case 'today-pick': todayPick(el); break;
    case 'today-refresh': todayRefresh(); break;
    case 'today-retry': todayRetry(); break;
    case 'today-unfold': todayUnfold(id); break;
    case 'today-repo': todayRepo(el.dataset.v ?? ''); break;
    case 'today-group': todayGroup(el.dataset.v ?? ''); break;
    case 'today-loop': todayLoop(id); break;
    case 'today-loop-day': todayLoopDay(id, el.dataset.v ?? ''); break;
    // Another module's action: said before the first await, so act() goes on in the same step.
    default: pass();
  }
}

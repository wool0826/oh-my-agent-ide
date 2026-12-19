// A mock-up task and the code task built from the user's pick on its card point at each other (T-0520,
// shared/mockupPick.ts), as chips where a task's revert links show.
import { builtFrom } from '../../shared/mockupPick';
import type { Task } from '../../shared/types';
import { esc, S, sym, t } from './core';
import { refChip } from './taskRef';

/** The link to the mock-up this task is built from, or to the task built from this mock-up. `inert` inside a row that is a button. */
export function mockupLinks(x: Task | null, inert = false): string {
  if (!x || !S) return '';
  const link = (key: 'mock.of' | 'mock.by', id: string | null | undefined) => {
    const chip = id ? refChip(id, { inert }) : null;
    return chip ? `<span class="rev-l">${sym('s-image')}${esc(t(key))} ${chip}</span>` : '';
  };
  return link('mock.of', x.mockupOf) + link('mock.by', builtFrom(x.id, S.tasks)?.id);
}

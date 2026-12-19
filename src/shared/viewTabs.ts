// What a press on a view tab and on a list row shows (T-0369). When the tabs are icons: shared/stripFit (T-0470).

/**
 * The screen a view tab leads to. The Worker tab pressed again in the Worker view goes back to the Worker list, from
 * a Worker's conversation too; any other press only shows its view.
 */
export function viewTabTarget<V extends string>(now: { view: string; wOpen: boolean }, v: V): { view: V; wOpen?: false } {
  return v === 'worker' && now.view === 'worker' && now.wOpen ? { view: v, wOpen: false } : { view: v };
}

/**
 * The list rows whose item shows in the right sidebar while the list stays: a repository, a memory file, the add
 * repository form and a waiting task. A folded right sidebar opens for them; an open one stays as it is.
 */
const SHOWN_RIGHT = new Set(['repo-select', 'repo-add-open', 'mem-select', 'open-queued']);

export const showsInRightSidebar = (action: string) => SHOWN_RIGHT.has(action);

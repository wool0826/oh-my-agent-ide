// The scope line of a task in the chat (T-0688). Main says it as a line of the Dispatcher's before the hand-out
// (dispatcher.ts sayScope), and the phone gets that line. The window shows the scope in the task's row of the hand-out
// card instead, so it does not draw the line. Which line is which task's is found from the texts, so old chats read the
// same way.
import { byUser, isHandout, type HandoutItem } from './handouts';
import { LANGS, tr } from './i18n';
import type { TaskStatus } from './types';
import { scopeLine, type TaskScope } from './requestScope';

export interface ScopeItem extends HandoutItem { text: string }
export interface ScopeTask { id: string; status: TaskStatus; scope?: TaskScope | null }

/** The line's labels in every language: a chat may hold lines said before the language was changed. */
const LABELS = LANGS.map((l) => ({ target: tr(l, 'scope.target'), change: tr(l, 'scope.change'), keep: tr(l, 'scope.keep') }));

const looksLikeScope = (c: ScopeItem) => c.kind === 'dispatcher' && LABELS.some((l) => c.text.startsWith(`${l.target} `));
const saysScope = (text: string, x: ScopeTask) => !!x.scope && LABELS.some((l) => scopeLine(x.scope!, l) === text);

/** The parts of a scope with something in them, in the order they are read. */
export function scopeParts(s: TaskScope | null | undefined): (keyof TaskScope)[] {
  return s ? (['target', 'change', 'keep'] as const).filter((k) => !!s[k]) : [];
}

/**
 * The scope lines among `items`, by message id, each with its task and the hand-out line it leads to. A hand-out takes
 * the nearest line above it that says its task's scope; with none (the scope was amended since), the line right before
 * it. A line of a task that is not handed out yet, in the turn going on, is one too (`handout` null), so it does not
 * show as a bubble while the Worker is made; one that ended without a hand-out has no card. Any other line stays a message.
 */
export function scopeLines(items: ScopeItem[], tasks: readonly ScopeTask[]): Map<string, { task: string; handout: string | null }> {
  const out = new Map<string, { task: string; handout: string | null }>();
  let open: ScopeItem[] = [];
  if (!items.some(looksLikeScope)) return out;
  const byId = new Map(tasks.map((x) => [x.id, x]));
  const handed = new Set<string>();
  // The line right before the hand-out lines being read, and the lines since the user's last word.
  let before: ScopeItem | null = null;
  let turn: ScopeItem[] = [];
  for (const c of items) {
    if (!isHandout(c)) {
      before = null;
      if (byUser(c)) turn = [];
      else if (looksLikeScope(c)) { open.push(c); turn.push(c); before = c; }
      continue;
    }
    if (!c.ref || handed.has(c.ref)) continue;
    handed.add(c.ref);
    const x = byId.get(c.ref);
    if (!x?.scope) continue;
    const line = open.filter((o) => saysScope(o.text, x)).pop() ?? (before && open.includes(before) ? before : null);
    if (!line) continue;
    out.set(line.id, { task: x.id, handout: c.id });
    open = open.filter((o) => o !== line);
  }
  for (const c of turn) {
    if (out.has(c.id)) continue;
    const x = tasks.find((y) => !handed.has(y.id) && y.status !== 'failed' && y.status !== 'cancelled' && saysScope(c.text, y));
    if (x) { handed.add(x.id); out.set(c.id, { task: x.id, handout: null }); }
  }
  return out;
}

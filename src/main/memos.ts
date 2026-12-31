// The user's memos (shared/memos.ts), changed from the sidebar or by the Dispatcher's memos tool (T-0881). Both say
// themselves when the Dispatcher must hear of a change to what is shared.
import { store } from './store';
import { nowIso, uid } from './util';
import { cleanMemo } from '../shared/memos';
import type { Memo } from '../shared/types';

export const memo = (id: string): Memo | undefined => store.data.memos?.find((m) => m.id === id);

/** A new memo's id; null when there is nothing to keep. */
export function addMemo(text: string, shared = false): string | null {
  const clean = cleanMemo(text);
  if (!clean) return null;
  const at = nowIso();
  const m: Memo = { id: uid(), text: clean, shared, createdAt: at, updatedAt: at };
  (store.data.memos ??= []).push(m);
  store.changed();
  return m.id;
}

/** Whether the Dispatcher reads another text now: the memo was shared, or is. An empty text changes nothing. */
export function updateMemo(id: string, patch: { text?: string; shared?: boolean }): boolean {
  const m = memo(id);
  if (!m) return false;
  const was = m.shared;
  if (patch.text !== undefined) {
    const clean = cleanMemo(patch.text);
    if (clean && clean !== m.text) { m.text = clean; m.updatedAt = nowIso(); }
  }
  if (patch.shared !== undefined) m.shared = !!patch.shared;
  store.changed();
  return was || m.shared;
}

/** Whether the memo was shared. */
export function removeMemo(id: string): boolean {
  const m = memo(id);
  if (!m) return false;
  store.data.memos = store.data.memos!.filter((x) => x.id !== id);
  store.changed();
  return m.shared;
}

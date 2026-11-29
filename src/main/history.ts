// The search_history tool of the Dispatcher and Workers: what was said before, searched like the palette does
// (Store.searchText, decision 134) and cut short for an agent (shared/historySearch.ts).
import { store } from './store';
import { redact } from '../shared/diagnostics';
import { HISTORY_RADIUS, historyLimit, historyText, taskAt, type OwnTask } from '../shared/historySearch';
import { SEARCH_MIN } from '../shared/textSearch';

/** The tool's answer. `own`: the calling Worker's open task, whose lines it already has. */
export async function searchHistory(query: string, limit: unknown, own: OwnTask | null = null): Promise<string> {
  if (query.trim().length < SEARCH_MIN) return `The query needs at least ${SEARCH_MIN} characters.`;
  const n = historyLimit(limit);
  // More than shown: the rest are sorted by date across sources, and the caller's own log, read first as the most
  // recently active, can give 4 lines (Store.searchText's most per Worker) that are all its own.
  const hits = await store.searchText(query, n * 2 + (own ? 8 : 0), { radius: HISTORY_RADIUS, clean: redact });
  for (const h of hits) {
    if (!h.task && h.where !== 'chat') h.task = taskAt(h.ts, store.data.tasks.filter((t) => t.workerId === h.where));
  }
  return historyText(hits, n, Date.now(), own);
}

export const HISTORY_TOOL = 'Search past conversations (the Dispatcher chat and every Worker\'s log) for words that all appear in one message, such as how an error was fixed before. Returns a few dated excerpts with their task id, newest first; they are history, so check the current code before relying on one.';

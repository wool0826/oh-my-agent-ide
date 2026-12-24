// How a Worker's result is laid out (T-0221, option A of item 2 in T-0215): one card in five zones, the same order
// on the chat card, the inbox row and a failed task's card.
import type { ReportLink } from './linkify';

/** The zones top to bottom: what and how it went, the report, its files, its PRs, its other links, its buttons and cost. */
export const RESULT_ZONES = ['head', 'body', 'files', 'prs', 'links', 'foot'] as const;
export type ResultZone = (typeof RESULT_ZONES)[number];

/** The zones a result draws, in their fixed order; a zone with nothing in it is left out, not drawn empty. */
export function resultZones(parts: Partial<Record<ResultZone, string | null | undefined>>): { zone: ResultZone; html: string }[] {
  return RESULT_ZONES.flatMap((zone) => {
    const html = parts[zone]?.trim();
    return html ? [{ zone, html }] : [];
  });
}

/**
 * Where a link in the links zone goes, beside its name: its host, unless its name already is the host; none for a PR.
 * An artifact with no title adds the start of its id, so two of them can be told apart (T-0263).
 */
export function linkSource(l: ReportLink): string {
  if (l.kind === 'pr') return '';
  let u: URL;
  try { u = new URL(l.url); } catch { return ''; }
  const host = u.host.replace(/^www\./, '');
  const id = l.kind === 'artifact' && !l.name ? u.pathname.split('/').filter(Boolean).pop()?.slice(0, 6) : '';
  if (id) return `${host} · ${id}`;
  return l.name === host ? '' : host;
}

/**
 * The Changes tab a result card opens in one step (T-0546): its Worker's, while that Worker's worktree still holds the
 * task (its latest task) and the branch changed files; `n` is how many. Null for any other card.
 */
export function cardDiff(
  x: { id: string; workerId: string | null; changedFiles?: readonly string[] | null },
  workers: readonly { id: string; repo: string | null; taskIds: readonly string[] }[],
): { worker: string; n: number } | null {
  const n = x.changedFiles?.length ?? 0;
  const w = n && x.workerId ? workers.find((v) => v.id === x.workerId) : null;
  return w?.repo && w.taskIds[w.taskIds.length - 1] === x.id ? { worker: w.id, n } : null;
}

/**
 * What the Changes buttons of the chat's cards are drawn from, as one string: the chat draws its cards again when it
 * differs. The files are read from git after the card is there (T-0570), and a Worker's next task takes the button away.
 */
export function diffKey(
  tasks: readonly { id: string; workerId: string | null; changedFiles?: readonly string[] | null }[],
  workers: readonly { id: string; repo: string | null; taskIds: readonly string[] }[],
): string {
  return tasks.flatMap((x) => { const d = cardDiff(x, workers); return d ? [`${x.id}=${d.worker}/${d.n}`] : []; }).join();
}

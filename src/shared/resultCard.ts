// How a Worker's result is laid out (T-0221, option A of item 2 in T-0215): one card in five zones, the same order
// on the chat card, the inbox row, the Worker's summary and a failed task's card.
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

// What a result card previews (T-0689): of a task's files, the ones shown with their first lines or first screen, the
// ones that stay chips, and the artifact links that go with the file they were published from.
import { isDiffPath } from './diffText';
import { previewHow } from './filePreview';
import type { ReportLink } from './linkify';
import { publishedFrom, type Published } from './published';

export const RESULT_PREVIEW = {
  /** Files with a preview on one card; the rest stay chips. */
  max: 4,
  /** Lines and rows of a file shown alone, and of one among several. */
  one: { lines: 8, rows: 6 },
  many: { lines: 5, rows: 4 },
} as const;

export interface PreviewItem { path: string; /** The artifact published from this file. */ link: ReportLink | null }

/**
 * A card's files (without its screenshots) and links, sorted into previews, chips and the links left. A file shown with
 * its artifact comes first, so its link is never lost to the limit; the others keep the order they were reported in.
 * A patch keeps its chip, which has its own view in the card.
 */
export function resultPreviews(files: readonly string[], links: readonly ReportLink[], said?: readonly Published[]): { items: PreviewItem[]; chips: string[]; links: ReportLink[] } {
  const can = files.filter((f) => previewHow(f) !== 'none' && !isDiffPath(f));
  const from = publishedFrom(can, links, said);
  const order = [...can.filter((f) => from.has(f)), ...can.filter((f) => !from.has(f))];
  const items = order.slice(0, RESULT_PREVIEW.max).map((path) => ({ path, link: from.get(path) ?? null }));
  const shown = new Set(items.map((x) => x.path));
  const joined = new Set(items.map((x) => x.link));
  return { items, chips: files.filter((f) => !shown.has(f)), links: links.filter((l) => !joined.has(l)) };
}

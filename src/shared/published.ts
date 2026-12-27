// Which file an artifact was published from (T-0689): the Worker's own Artifact calls say so, kept on its task
// (Task.published) so a result card can show the link and the file as one item (shared/resultPreview.ts).
import { sameKey } from './fileList';
import { fileKind } from './filePreview';
import { linkKey, reportLinks, type ReportLink } from './linkify';

export interface Published { url: string; path: string }

/** An Artifact call that puts a page up: its file, and the page's address when it updates one. Null for any other call. */
export interface PublishUse { path: string; url: string | null }

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

export function publishUse(name: string, input: unknown): PublishUse | null {
  if (name !== 'Artifact' || !input || typeof input !== 'object') return null;
  const i = input as Record<string, unknown>;
  const path = text(i.file_path);
  // An upload to the page's store and a type's data file are not the page.
  if (!path || i.asset === true || (i.action !== undefined && i.action !== 'publish') || fileKind(path) !== 'html') return null;
  return { path, url: text(i.url) };
}

/** The address a finished call put its page at: the one it updated, else the first artifact its result names. */
export function publishedUrl(use: PublishUse, output: string): string | null {
  return use.url ?? reportLinks(output).find((l) => l.kind === 'artifact')?.url ?? null;
}

const MAX = 50;

/** The task's list with one more: a page published again keeps its newest file. */
export function notePublished(list: readonly Published[] | undefined, add: Published): Published[] {
  const key = linkKey(add.url);
  return [...(list ?? []).filter((x) => linkKey(x.url) !== key), add].slice(-MAX);
}

/**
 * The HTML file each artifact link was published from, among a card's files: by what the task's calls said, and when
 * they said nothing about either (an older task, another agent) the card's only HTML file for its only artifact. More
 * than one of either without a word is not guessed.
 */
export function publishedFrom(files: readonly string[], links: readonly ReportLink[], said: readonly Published[] = []): Map<string, ReportLink> {
  const pages = files.filter((f) => fileKind(f) === 'html');
  const arts = links.filter((l) => l.kind === 'artifact');
  const out = new Map<string, ReportLink>();
  for (const l of arts) {
    const from = said.find((x) => linkKey(x.url) === linkKey(l.url));
    const file = from && pages.find((f) => sameKey(f.trim()) === sameKey(from.path));
    if (file && !out.has(file)) out.set(file, l);
  }
  if (!out.size && pages.length === 1 && arts.length === 1) {
    const known = said.some((x) => linkKey(x.url) === linkKey(arts[0].url) || sameKey(x.path) === sameKey(pages[0].trim()));
    if (!known) out.set(pages[0], arts[0]);
  }
  return out;
}

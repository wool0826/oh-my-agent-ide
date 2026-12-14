// What a decision points to for reading before it is answered (T-0366): the artifacts, pages and files its asker
// named, for the whole question or for one of its options. The card lists the question's own as chips and gives an
// option with its own a view button.
import { linkKey, reportLinks, shortUrls, urlEnd } from './linkify';
import { isImagePath, isLocalPath } from './shots';
import type { DecisionOption, DecisionRef } from './types';

/** At most this many on one card, so a long message full of links does not make it a list. */
export const MAX_REFS = 12;
/** The chips a card shows before its "+N" chip, when it has more than this. */
export const REFS_SHOWN = 3;

/**
 * A path from a disk's root in running text: a drive letter or one leading slash, at the start or after a space, a
 * bracket or a quote (so the slashes inside a URL are not one). It ends at a space or a quote.
 */
const PATH_RUN = /(?<=^|[\s(`'"[“‘])(?:[A-Za-z]:[\\/]|\/(?!\/))[^\s`'"<>|*?]+/g;
/** A file, not a folder or a word with a slash ("and/or"): its last part has an extension. */
const FILE_END = /[^\\/]\.[A-Za-z0-9]{1,8}$/;

/** A link or a path as a ref, or null for anything else (a relative path cannot be opened from the card). */
export function toRef(link: string, name?: string | null, option?: string | null): DecisionRef | null {
  const s = String(link ?? '').trim();
  const extra = { ...(name?.trim() ? { name: name.trim() } : {}), ...(option ? { option } : {}) };
  if (/^https?:\/\/[^/.\s]/.test(s)) return { url: s.slice(0, urlEnd(s)), ...extra };
  if (isLocalPath(s) && !/\s/.test(s)) return { path: s, ...extra };
  return null;
}

/** The URLs and file paths a text names, in that order, once each. A Markdown link's words are its name. */
export function textRefs(text: string | null | undefined, option?: string): DecisionRef[] {
  const s = String(text ?? '');
  if (!s.trim()) return [];
  const out: DecisionRef[] = [];
  for (const l of reportLinks(s)) {
    // Only a name the text gave: a PR's number, a page's host and "Artifact" are drawn from the URL (refLabel).
    const named = l.kind === 'artifact' || (l.kind === 'link' && s.includes(`](${l.url}`)) ? l.name : '';
    out.push({ url: l.url, ...(named ? { name: named } : {}), ...(option ? { option } : {}) });
  }
  for (const m of s.matchAll(PATH_RUN)) {
    const path = m[0].slice(0, urlEnd(m[0]));
    if (FILE_END.test(path) && isLocalPath(path)) out.push({ path, ...(option ? { option } : {}) });
  }
  return out;
}

/** Two refs to one page or one file are one: a URL by linkKey, a path whatever its slashes and case. */
export const refKey = (r: DecisionRef) => (r.url ? `u:${linkKey(r.url)}` : `p:${String(r.path ?? '').replace(/\\/g, '/').toLowerCase()}`);

/**
 * A decision's refs: the ones its asker gave (`given`), then each option's from its description, then the
 * question's from `texts` (the question, its context, what the asker said just before). An option a given ref names
 * that the decision does not have makes it the question's. Once each for each option (two options may show one
 * mock-up), and the question's only when no option has it; the first one kept, at most MAX_REFS.
 */
export function decisionRefs(a: { given?: readonly DecisionRef[] | null; options: readonly DecisionOption[]; texts: readonly (string | null | undefined)[] }): DecisionRef[] {
  const labels = new Set(a.options.map((o) => o.label));
  const given = (a.given ?? []).map((r) => (r.option && !labels.has(r.option) ? { ...r, option: undefined } : r));
  const all = [
    ...given,
    ...a.options.flatMap((o) => textRefs(o.description, o.label)),
    ...a.texts.flatMap((x) => textRefs(x)),
  ];
  const seen = new Set<string>();
  const out: DecisionRef[] = [];
  for (const r of all) {
    if (!r.url && !r.path) continue;
    const key = refKey(r);
    const own = `${r.option ?? ''}\n${key}`;
    if (seen.has(own) || (!r.option && seen.has(key))) continue;
    seen.add(own);
    seen.add(key);
    const { option, ...rest } = r;
    out.push(option ? { ...rest, option } : rest);
    if (out.length >= MAX_REFS) break;
  }
  return out;
}

export type RefKind = 'artifact' | 'link' | 'image' | 'file';

const ARTIFACT = /^https:\/\/claude\.ai\/(?:code\/)?artifacts?\/[\w-]+/;

export function refKind(r: DecisionRef): RefKind {
  if (r.url) return ARTIFACT.test(r.url) ? 'artifact' : 'link';
  return r.path && isImagePath(r.path) ? 'image' : 'file';
}

/** What a chip reads: its name, else a PR's number, `artifact` for an untitled artifact, a page's host, a file's name. */
export function refLabel(r: DecisionRef, artifact: string): string {
  if (r.name) return r.name;
  if (r.url) {
    const l = reportLinks(r.url)[0];
    if (!l) return r.url;
    return l.kind === 'pr' ? `PR #${l.name}` : l.name || artifact;
  }
  return String(r.path ?? '').split(/[\\/]/).pop() || String(r.path ?? '');
}

/** The refs of the whole question (the card's Refs row), and the chips it shows before "+N" unless it is `open`. */
export function questionRefs(refs: readonly DecisionRef[] | null | undefined, open: boolean) {
  const all = (refs ?? []).filter((r) => !r.option);
  const shown = open || all.length <= REFS_SHOWN ? all.length : REFS_SHOWN;
  return { all, shown, more: all.length - shown };
}

/**
 * What an option's view button does: show its picture in the viewer, else open its page, else open its file. Null
 * when the option has no ref.
 */
export function optionView(refs: readonly DecisionRef[] | null | undefined, option: string): { image: string } | { url: string } | { path: string } | null {
  const own = (refs ?? []).filter((r) => r.option === option);
  const image = own.find((r) => refKind(r) === 'image');
  if (image) return { image: image.path! };
  const page = own.find((r) => r.url);
  if (page) return { url: page.url! };
  return own[0]?.path ? { path: own[0].path } : null;
}

/** The pictures the viewer steps through, in the options' order, each with its option and the option's page if any. */
export function optionPictures(refs: readonly DecisionRef[] | null | undefined, options: readonly DecisionOption[]) {
  return options.flatMap((o) => {
    const own = (refs ?? []).filter((r) => r.option === o.label);
    const url = own.find((r) => r.url)?.url ?? null;
    return own.filter((r) => refKind(r) === 'image').map((r) => ({ option: o.label, path: r.path!, url }));
  });
}

/**
 * An option's description as its button reads it (T-0366): a button cannot hold links, and the view button opens
 * them, so each URL is its short name (shortUrls) and each file path its file name.
 */
export function shortRefs(text: string, artifact: string): string {
  return shortUrls(text, artifact).replace(PATH_RUN, (run) => {
    const path = run.slice(0, urlEnd(run));
    return FILE_END.test(path) && isLocalPath(path) ? (path.split(/[\\/]/).pop() ?? path) + run.slice(path.length) : run;
  });
}

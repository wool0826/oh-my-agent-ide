// A patch as text (T-0367): a `.diff` or `.patch` file a Worker reported, or a ```diff block in a message, split into
// the files the Changes tab already draws (shared/diffView.ts). A result card opens one in place (renderer/ui/chatDiff.ts).
import type { DiffFile } from './types';

/** A reported file the result card can open as a patch. */
export const isDiffPath = (p: string) => /\.(diff|patch)$/i.test(p.trim());

/** A code block drawn as a patch, by its fence's language. */
export const isDiffLang = (lang: string) => /^(diff|patch|udiff)$/i.test(lang.trim());

export const DIFF_LIMITS = {
  /** A patch file larger than this is not read: its card shows its size only. */
  bytes: 4 * 1024 * 1024,
  /** Files a card draws before its "+N" row. */
  cardFiles: 8,
  /** A code block of more lines than this starts folded. */
  codeLines: 40,
} as const;

/** What main read of a reported patch file: its files, or why there are none (too big, not readable). */
export type DiffRead = { state: 'ok'; files: DiffFile[]; size: number } | { state: 'big'; size: number } | { state: 'none' };

/** A path from a `---`/`+++`/`diff --git` line: no `a/`, `b/` or quotes, nor the date `diff -u` puts after a tab. */
function cleanPath(s: string): string {
  let p = s.split('\t')[0].trim();
  if (p.startsWith('"') && p.endsWith('"') && p.length > 1) p = p.slice(1, -1);
  return p.replace(/^[ab]\//, '');
}

interface Cur { path: string; old: string; status: DiffFile['status']; body: string[]; added: number; removed: number; binary: boolean; git: boolean }

/** A line that ends git format-patch's mail: the signature mark. */
const SIGNATURE = '-- ';

/**
 * The files of a patch, in order: each with its path (the new one; the old one for a deleted file), A/M/D/R, its
 * counts and its hunks. Git's own headers and a plain `diff -u` pair are both read. A hunk's line counts say where it
 * ends, but a patch written by hand often counts wrong, so patch lines after it still belong to its file; a hunk
 * header without counts runs to the next header. Patch lines before any header make one file without a path. Text
 * that holds no patch gives none.
 */
export function parseDiffText(text: string): DiffFile[] {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');
  // With headers, the lines before the first one are a mail's words (format-patch), not a patch.
  const headed = lines.some((l) => l.startsWith('@@') || l.startsWith('diff --git '));
  const out: Cur[] = [];
  let cur: Cur | null = null;
  /** Lines the current hunk still holds on each side; `open` for a header without counts. */
  let remOld = 0, remNew = 0, open = false;
  const start = (path: string, git: boolean): Cur => {
    const f: Cur = { path, old: path, status: 'M', body: [], added: 0, removed: 0, binary: false, git };
    out.push(f);
    remOld = remNew = 0; open = false;
    return f;
  };
  const add = (f: Cur, l: string) => {
    const line = l === '' ? ' ' : l;
    f.body.push(line);
    if (line[0] === '+') { f.added++; remNew--; } else if (line[0] === '-') { f.removed++; remOld--; } else if (line[0] === ' ') { remOld--; remNew--; }
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const counted = !open && (remOld > 0 || remNew > 0);
    const git = /^diff --git (\S+|"[^"]+") (\S+|"[^"]+")$/.exec(l);
    if (git) {
      cur = start(cleanPath(git[2]), true);
      cur.old = cleanPath(git[1]);
      continue;
    }
    // A ---/+++ pair outside a counted hunk names a file: git's own after its header, or a new one in `diff -u`.
    if (!counted && l.startsWith('--- ') && (lines[i + 1] ?? '').startsWith('+++ ')) {
      const f: Cur = cur && cur.git && !cur.body.length ? cur : (cur = start('', false));
      const a = l.slice(4).trim(), b = lines[i + 1].slice(4).trim();
      if (a === '/dev/null') f.status = 'A'; else f.old = cleanPath(a);
      if (b === '/dev/null') { f.status = 'D'; f.path = f.old; } else f.path = cleanPath(b);
      i++;
      // Lines under the pair are the file's even without a hunk header (a block written by hand).
      open = true;
      continue;
    }
    if (l.startsWith('@@')) {
      const f: Cur = cur ?? (cur = start('', false));
      f.body.push(l);
      const h = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(l);
      if (h) { remOld = h[1] === undefined ? 1 : Number(h[1]); remNew = h[2] === undefined ? 1 : Number(h[2]); open = false; } else open = true;
      continue;
    }
    if (!cur) {
      // Patch lines before any header: one file without a path.
      if (!headed && /^[+-]/.test(l) && !/^(\+\+\+|---)( |$)/.test(l)) { cur = start('', false); open = true; add(cur, l); }
      continue;
    }
    const f: Cur = cur;
    if (counted || open) {
      if (/^[-+ \\]/.test(l) || l === '') { if (l[0] === '\\') f.body.push(l); else add(f, l); continue; }
      // Something that is not a patch line ends the hunk.
      remOld = remNew = 0; open = false;
    }
    // Outside a hunk: git's headers before the first hunk, or lines a miscounted hunk left over.
    if (!f.body.length) {
      if (l.startsWith('new file mode')) f.status = 'A';
      else if (l.startsWith('deleted file mode')) { f.status = 'D'; f.path = f.old; }
      else if (l.startsWith('rename from ')) f.old = l.slice(12).trim();
      else if (l.startsWith('rename to ')) { f.status = 'R'; f.path = l.slice(10).trim(); }
      else if (/^Binary files .* differ$/.test(l) || l === 'GIT binary patch') f.binary = true;
    } else if (/^[-+ ]/.test(l) && l !== SIGNATURE) add(f, l);
  }
  return out.map((f): DiffFile => {
    const patch = f.binary ? '' : f.body.join('\n');
    return { path: f.path, status: f.status, added: f.added, removed: f.removed, patch, bytes: patch.length };
  });
}

export function diffTotals(files: readonly Pick<DiffFile, 'added' | 'removed'>[]): { added: number; removed: number } {
  let added = 0, removed = 0;
  for (const f of files) { added += f.added; removed += f.removed; }
  return { added, removed };
}

/** Whether a patch's hunks give line numbers: a block written by hand may have `@@ @@` or none at all. */
export const hasLineNumbers = (patch: string) => /^@@ -\d+(?:,\d+)? \+\d+/m.test(patch);

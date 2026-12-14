// PR comments the app hands to the Worker that opened the PR (main/prmonitor.ts), and the ones it keeps back (T-0364).
//
// A Worker runs gh as the user, so a comment it writes has the user's login: the author does not tell the two apart.
// A comment is the Worker's own when it carries WORKER_MARK (the Worker's prompt asks for it), or when gh printed its
// link to the Worker as it posted it. A comment written before the Worker last read the PR's comments itself was in
// front of it then. Such comments are marked seen without being sent, so no review round starts on them.

/** The hidden line a Worker ends every GitHub comment or reply with. */
export const WORKER_MARK = '<!-- oma-worker -->';

const MARK = /<!--\s*oma-worker\s*-->/i;

/** A comment on a PR as prmonitor reads it. `at`: when it was written; `ref`: its link's anchor (commentRef). */
export interface PrComment {
  id: string;
  author: string;
  body: string;
  where: string;
  at: string | null;
  ref: string | null;
}

/** What a task keeps about its PR's comments. */
export interface CommentMemo {
  seenCommentIds: string[];
  /** Anchors of the comments its Worker posted (commentRefs). */
  ownCommentRefs?: string[];
  /** When its Worker last read the PR's comments with gh. */
  commentsReadAt?: string | null;
}

const REF = /#(issuecomment-\d+|discussion_r\d+|pullrequestreview-\d+)\b/g;

/** The anchor of a comment's GitHub link (`issuecomment-1`, `discussion_r2`, `pullrequestreview-3`), or null. */
export function commentRef(url: string | null | undefined): string | null {
  if (!url) return null;
  return [...url.matchAll(REF)][0]?.[1] ?? null;
}

/** Every comment anchor in a text, once each, in order. */
export function commentRefs(text: string): string[] {
  return [...new Set([...text.matchAll(REF)].map((m) => m[1]))];
}

export function isWorkerComment(body: string): boolean {
  return MARK.test(body);
}

/** What a shell command does with PR comments: reads them, posts one, or both. */
export interface GhCommentUse { read: boolean; write: boolean }

const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);
const API_FIELDS = /(?:^|\s)(?:-[fF]|--field|--raw-field|--input)(?:\s|=|$)/;
const API_WRITE_METHOD = /(?:^|\s)(?:-X|--method)(?:\s+|=)['"]?(?:POST|PATCH|PUT)\b/i;
const API_GET = /(?:^|\s)(?:-X|--method)(?:\s+|=)['"]?GET\b/i;

/** One gh command (no `&&`, `|` or `;` in it). */
function ghPart(part: string): GhCommentUse | null {
  const m = part.match(/(?:^|[\s(&])gh(?:\.exe)?\s+(\w+)\s+(.*)$/s);
  if (!m) return null;
  const [, group, args] = m;
  const verb = args.match(/^\S+/)?.[0] ?? '';
  if ((group === 'pr' || group === 'issue') && verb === 'comment') return { read: false, write: true };
  if (group === 'pr' && verb === 'review') return { read: false, write: true };
  if ((group === 'pr' || group === 'issue') && verb === 'view') {
    const json = args.match(/--json(?:\s+|=)['"]?([\w,]+)/)?.[1] ?? '';
    const read = /(?:^|\s)(?:--comments|-c)(?=\s|$)/.test(args) || /\b(?:comments|reviews)\b/.test(json);
    return read ? { read: true, write: false } : null;
  }
  if (group !== 'api') return null;
  // The endpoint: flags (-X POST, -H …) may come before it.
  const path = args.split(/\s+/).find((w) => /^['"]?\/?(?:repos\/|graphql['"]?$)/.test(w))?.replace(/^['"]|['"]$/g, '') ?? '';
  if (path === 'graphql') {
    if (/\bmutation\b/.test(args) && /add\w*(?:Comment|Review|Reply)\b/.test(args)) return { read: false, write: true };
    return /\b(?:comments|reviews|reviewThreads)\b/.test(args) ? { read: true, write: false } : null;
  }
  if (!/\/(?:comments|replies|reviews)\b/.test(path)) return null;
  const write = !API_GET.test(args) && (API_WRITE_METHOD.test(args) || API_FIELDS.test(args));
  return write ? { read: false, write: true } : { read: true, write: false };
}

/** Whether a tool call reads or posts PR comments with gh; null when it does neither. */
export function ghCommentUse(name: string, input: unknown): GhCommentUse | null {
  if (!SHELL_TOOLS.has(name) || !input || typeof input !== 'object') return null;
  const cmd = (input as { command?: unknown }).command;
  if (typeof cmd !== 'string') return null;
  let out = null as GhCommentUse | null;
  for (const part of cmd.split(/&&|\|\||[;|\n]/)) {
    const u = ghPart(part);
    if (u) out = { read: !!out?.read || u.read, write: !!out?.write || u.write };
  }
  return out;
}

/** What a tool result printed: its text, or its text blocks. */
export function toolResultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((b) => (b && typeof b === 'object' && (b as { type?: unknown }).type === 'text' ? String((b as { text?: unknown }).text ?? '') : '')).join('\n');
}

const MAX_REFS = 200;

/**
 * A gh call the Worker made finished. A post: the links gh printed are its own comments. A read: what was written
 * until now was in front of it. A call that did both only counts as the read, since what it printed is not all its own.
 */
export function noteCommentUse(memo: CommentMemo, use: GhCommentUse, output: string, at: string) {
  if (use.read) {
    memo.commentsReadAt = at;
    return;
  }
  const refs = commentRefs(output);
  if (refs.length) memo.ownCommentRefs = [...new Set([...(memo.ownCommentRefs ?? []), ...refs])].slice(-MAX_REFS);
}

/**
 * The comments not seen yet: `fresh` go to the Worker, `quiet` are marked seen without being sent (its own, or
 * written before it last read the comments).
 */
export function sortComments(list: PrComment[], memo: CommentMemo): { fresh: PrComment[]; quiet: PrComment[] } {
  const own = new Set(memo.ownCommentRefs ?? []);
  const readAt = memo.commentsReadAt ? Date.parse(memo.commentsReadAt) : NaN;
  const fresh: PrComment[] = [];
  const quiet: PrComment[] = [];
  for (const c of list) {
    if (memo.seenCommentIds.includes(c.id)) continue;
    const at = c.at ? Date.parse(c.at) : NaN;
    const known = isWorkerComment(c.body) || (!!c.ref && own.has(c.ref)) || (at <= readAt);
    (known ? quiet : fresh).push(c);
  }
  return { fresh, quiet };
}

/** What every task on one PR knows of its comments, for the task that takes the next round (with shared/prs.ts adoptSeen). */
export function adoptCommentMemo(owner: CommentMemo, all: CommentMemo[]) {
  const refs = [...new Set([...(owner.ownCommentRefs ?? []), ...all.flatMap((t) => t.ownCommentRefs ?? [])])];
  if (refs.length) owner.ownCommentRefs = refs.slice(-MAX_REFS);
  const reads = [owner, ...all].map((t) => t.commentsReadAt).filter((x): x is string => !!x);
  if (reads.length) owner.commentsReadAt = reads.reduce((a, b) => (Date.parse(b) > Date.parse(a) ? b : a));
}

/** The start of the Dispatcher's line about a review round a Worker finished: one per task, the latest replacing the one before. */
export const reviewPrefix = (taskId: string) => `Review comments on ${taskId} were handled by its Worker:`;

/** The Dispatcher's line about a review round, which wakes nothing; `news` is what the Worker reported. */
export const reviewNote = (taskId: string, news: string) => `${reviewPrefix(taskId)} ${news}`;

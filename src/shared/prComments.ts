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
  /** When its Worker last read PR comments with gh, by PR number; '' is the PR of its branch (no number given). */
  commentReads?: Record<string, string>;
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

/** Carries the Worker mark. A review body has no link gh prints, so the mark is all that tells a Worker's own apart. */
export function isWorkerComment(body: string): boolean {
  return MARK.test(body);
}

/** What a shell command does with PR comments: reads them (`prs`: whose, as commentReads keys), posts one, or both. */
export interface GhCommentUse { read: boolean; write: boolean; prs: string[] }

/**
 * Not Monitor: its result comes before its command prints anything, so there are no links to take as the Worker's own,
 * and a watch for new comments (`since=…`) must not count the ones before it as read: they would never be handed over.
 */
const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);
const API_FIELDS = /(?:^|\s)(?:-[fF]|--field\b|--raw-field\b|--input\b)/;
const API_WRITE_METHOD = /(?:^|\s)(?:-X|--method)(?:\s+|=)['"]?(?:POST|PATCH|PUT)\b/i;
const API_GET = /(?:^|\s)(?:-X|--method)(?:\s+|=)['"]?GET\b/i;
/** The PR a `gh pr view` names: a number or a PR link; a branch or nothing is the branch's own PR (''). */
const VIEW_PR = /(?:^|\s)['"]?(?:https?:\/\/[^\s'"]+\/(?:pull|issues)\/)?(\d+)(?=['"#]|\s|$)/;
const WRITE: GhCommentUse = { read: false, write: true, prs: [] };
const read = (pr: string): GhCommentUse => ({ read: true, write: false, prs: [pr] });

/**
 * One gh command (no `&&`, `|` or `;` in it), which starts the part: words quoted in another command (a commit
 * message, an echo) are not taken for one. A read of no PR in particular (one comment by its id) is not a read.
 */
function ghPart(part: string): GhCommentUse | null {
  const m = part.match(/^\s*(?:[&(]\s*|\$\(\s*)?gh(?:\.exe)?\s+(\w+)\s+(.*)$/s);
  if (!m) return null;
  const [, group, args] = m;
  const verb = args.match(/^\S+/)?.[0] ?? '';
  const rest = args.slice(verb.length);
  if ((group === 'pr' || group === 'issue') && verb === 'comment') return WRITE;
  if (group === 'pr' && verb === 'review') return WRITE;
  if ((group === 'pr' || group === 'issue') && verb === 'view') {
    const json = rest.match(/--json(?:\s+|=)['"]?([\w,]+)/)?.[1] ?? '';
    const reads = /(?:^|\s)(?:--comments|-c)(?=\s|$)/.test(rest) || /\b(?:comments|reviews)\b/.test(json);
    return reads ? read(rest.match(VIEW_PR)?.[1] ?? '') : null;
  }
  if (group !== 'api') return null;
  // The endpoint: flags (-X POST, -H …) may come before it.
  const path = args.split(/\s+/).find((w) => /^['"]?\/?(?:repos\/|graphql['"]?$)/.test(w))?.replace(/^['"]|['"]$/g, '') ?? '';
  if (path === 'graphql') {
    if (/\bmutation\b/.test(args) && /add\w*(?:Comment|Review|Reply)\b/.test(args)) return WRITE;
    const pr = args.match(/pullRequest\s*\(\s*number\s*:\s*(\d+)/)?.[1];
    return pr && /\b(?:comments|reviews|reviewThreads)\b/.test(args) ? read(pr) : null;
  }
  if (!/\/(?:comments|replies|reviews)\b/.test(path)) return null;
  if (!API_GET.test(args) && (API_WRITE_METHOD.test(args) || API_FIELDS.test(args))) return WRITE;
  const pr = path.match(/\/(?:pulls|issues)\/(\d+)\//)?.[1];
  return pr ? read(pr) : null;
}

/** Whether a tool call reads or posts PR comments with gh; null when it does neither. */
export function ghCommentUse(name: string, input: unknown): GhCommentUse | null {
  if (!SHELL_TOOLS.has(name) || !input || typeof input !== 'object') return null;
  const cmd = (input as { command?: unknown }).command;
  if (typeof cmd !== 'string') return null;
  let out = null as GhCommentUse | null;
  for (const part of cmd.split(/&&|\|\||[;|\n]/)) {
    const u = ghPart(part);
    if (u) out = { read: !!out?.read || u.read, write: !!out?.write || u.write, prs: [...new Set([...(out?.prs ?? []), ...u.prs])] };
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
 * A gh call the Worker made went through; `at` is when it was made. A post: the links gh printed are its own
 * comments. A read: what was written before the call was in front of it. A call that did both only counts as the
 * read, since what it printed is not all its own.
 */
export function noteCommentUse(memo: CommentMemo, use: GhCommentUse, output: string, at: string) {
  if (use.read) {
    memo.commentReads = { ...memo.commentReads, ...Object.fromEntries(use.prs.map((pr) => [pr, at])) };
    return;
  }
  const refs = commentRefs(output);
  if (refs.length) memo.ownCommentRefs = [...new Set([...(memo.ownCommentRefs ?? []), ...refs])].slice(-MAX_REFS);
}

const later = (a: string | undefined, b: string | undefined) => (!a ? b : !b ? a : Date.parse(b) > Date.parse(a) ? b : a);

/**
 * The comments of PR `pr` (its number) not seen yet: `fresh` go to the Worker, `quiet` are marked seen without being
 * sent (its own, or written before it last read that PR's comments).
 */
export function sortComments(list: PrComment[], memo: CommentMemo, pr: string | null): { fresh: PrComment[]; quiet: PrComment[] } {
  const own = new Set(memo.ownCommentRefs ?? []);
  const reads = memo.commentReads ?? {};
  const last = later(reads[''], pr ? reads[pr] : undefined);
  const readAt = last ? Date.parse(last) : NaN;
  const fresh: PrComment[] = [];
  const quiet: PrComment[] = [];
  for (const c of list) {
    if (memo.seenCommentIds.includes(c.id)) continue;
    const at = c.at ? Date.parse(c.at) : NaN;
    const known = isWorkerComment(c.body) || (!!c.ref && own.has(c.ref)) || at < readAt;
    (known ? quiet : fresh).push(c);
  }
  return { fresh, quiet };
}

/**
 * The comments handed to the Worker, one a line. When the inline ones could not be read (`inlineFailed`: why), the
 * message says so and how to read them (`api`: the gh api path), so "none listed" is not taken as "none" (T-0572).
 */
export function reviewBody(fresh: PrComment[], inlineFailed: string | null = null, api = ''): string {
  const lines = fresh.map((c) => `- @${c.author} (${c.where}): ${c.body.trim()}`).join('\n');
  if (!inlineFailed) return lines;
  const how = api ? ` Read them yourself with \`gh api ${api} --paginate\` before you treat the review as handled.` : '';
  return `${lines}\n\nInline comments on the code could not be read (${inlineFailed}), so the list above has only the general ones. This does not mean there are none.${how}`;
}

/** What every task on one PR knows of its comments, for the task that takes the next round (with shared/prs.ts adoptSeen). */
export function adoptCommentMemo(owner: CommentMemo, all: CommentMemo[]) {
  const refs = [...new Set([...(owner.ownCommentRefs ?? []), ...all.flatMap((t) => t.ownCommentRefs ?? [])])];
  if (refs.length) owner.ownCommentRefs = refs.slice(-MAX_REFS);
  const reads: Record<string, string> = {};
  for (const t of [owner, ...all]) for (const [k, v] of Object.entries(t.commentReads ?? {})) reads[k] = later(reads[k], v)!;
  if (Object.keys(reads).length) owner.commentReads = reads;
}

/** The start of the Dispatcher's line about a review round a Worker finished: one per task, the latest replacing the one before. */
export const reviewPrefix = (taskId: string) => `Review comments on ${taskId} were handled by its Worker:`;

/** The Dispatcher's line about a review round, which wakes nothing; `news` is what the Worker reported. */
export const reviewNote = (taskId: string, news: string) => `${reviewPrefix(taskId)} ${news}`;

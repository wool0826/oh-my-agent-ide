import type { Task, WorkerLogItem } from './types';

/**
 * read_result (T-0483): a task's whole final report for the Dispatcher, which read_worker and the result lines cut. The
 * report is not kept on the task (only its RESULT line is, as `summary`); it is the Worker's message in its log.
 */

/** Characters of a report one read_result call returns; a longer one is read in pages by offset. */
export const RESULT_PAGE = 12_000;
/** A page ends at a line end when one is this close to its full length. */
const LINE_SLACK = 1_500;

const TASK_MARK = /^\[Task (T-\d+)\]/;
const hasResult = (text: string) => /^[ \t]*RESULT:/im.test(text);

/** The log lines it reads: who wrote it and what, and the task an event line is about. */
type LogLine = Pick<WorkerLogItem, 'from' | 'text' | 'task'>;

/**
 * A line that starts a task's part of the log, or carries on in it: a message handing it over ("[Task T-0012] Title"),
 * or an event about it (a follow-up task opened, its steps): that task's id.
 */
export function taskMark(item: LogLine): string | null {
  if (item.from === 'event' && item.task) return item.task;
  return item.from === 'worker' ? null : TASK_MARK.exec(item.text.trimStart())?.[1] ?? null;
}

/**
 * The task's latest report in its Worker's log: the last message the Worker wrote with a RESULT line while that task
 * was its own, from a "[Task T-xxxx]" message to it until one for another task (review and CI rounds stay in it).
 * `count`: the reports it wrote for the task, the latest included. Null when there is none in `items`.
 */
export function taskReport(items: readonly LogLine[], taskId: string): { text: string; count: number } | null {
  let cur: string | null = null;
  let last: string | null = null;
  let count = 0;
  for (const i of items) {
    const m = taskMark(i);
    if (m) { cur = m; continue; }
    if (cur === taskId && i.from === 'worker' && hasResult(i.text)) { last = i.text; count++; }
  }
  return last === null ? null : { text: last.trim(), count };
}

/** The FILE: and LINK: lines of a report, as written, once each. */
export function reportRefs(text: string): string[] {
  const out = text.split('\n').map((l) => l.trim()).filter((l) => /^(FILE|LINK):\s*\S/i.test(l));
  return [...new Set(out)];
}

/** One page of a long text from `offset`: it ends at a line end near the page's size, and `next` is where the rest starts. */
export function textPage(text: string, offset: number, size = RESULT_PAGE): { text: string; next: number | null } {
  const from = Math.max(0, Math.floor(offset));
  if (text.length - from <= size) return { text: text.slice(from), next: null };
  const nl = text.lastIndexOf('\n', from + size - 1);
  const end = nl > from + size - LINE_SLACK ? nl + 1 : from + size;
  return { text: text.slice(from, end), next: end };
}

type ResultTask = Pick<Task, 'id' | 'title' | 'status' | 'prUrl' | 'prState' | 'summary' | 'summaryEdits' | 'files' | 'links' | 'workerId' | 'branch'>;

/**
 * What read_result returns: the task's line, its FILE:/LINK: lines (the report's and the ones the app kept), and the
 * report from `offset`, a page at a time, with the offset of the rest. Without a report in the log it says so and
 * gives the summary; `searched`: only that many of the log's last lines were read. `error` when the offset is past the end.
 */
export function resultView(task: ResultTask, report: { text: string; count: number } | null, offset = 0, searched: number | null = null): { text: string; error?: boolean } {
  const pr = task.prUrl ? `, PR ${task.prUrl}${task.prState ? ` ${task.prState.toLowerCase()}` : ''}` : task.branch ? `, branch ${task.branch}` : '';
  const head = `${task.id} "${task.title}" (${task.status}${pr})`;
  const kept = [...task.files.map((f) => `FILE: ${f}`), ...(task.links ?? []).map((l) => `LINK: ${l}`)];
  const refs = [...new Set([...(report ? reportRefs(report.text) : []), ...kept])];
  const refBlock = refs.length ? `\n\n${refs.join('\n')}` : '';
  if (!report) {
    const where = !task.workerId ? 'it has no Worker yet'
      : searched === null ? `${task.workerId}'s log has no report for it`
      : `none in the last ${searched} lines of ${task.workerId}'s log`;
    return { text: `${head}\nNo full report: ${where}.${task.summary ? `\nSummary${task.summaryEdits?.length ? ' (edited by the Dispatcher)' : ''}: ${task.summary}` : ''}${refBlock}` };
  }
  const total = report.text.length;
  if (offset > 0 && offset >= total) return { text: `Offset ${offset} is past the end: the report has ${total} characters.`, error: true };
  const page = textPage(report.text, offset);
  const from = Math.max(0, Math.floor(offset));
  const range = page.next === null && from === 0 ? `${total} characters` : `characters ${from}–${from + page.text.length} of ${total}`;
  const rounds = report.count > 1 ? `, the latest of ${report.count}` : '';
  const more = page.next === null ? '' : `\n\n(more: read_result with offset ${page.next})`;
  return { text: `${head}${refBlock}\n\nReport (${range}${rounds}):\n${page.text.trimEnd()}${more}` };
}

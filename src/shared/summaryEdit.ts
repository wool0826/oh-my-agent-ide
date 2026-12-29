// The Dispatcher's corrections of a summary (T-0512, edit_summary): a finished task's result summary, or a topic's
// summary in the Today digest, when it is wrong or stale. Each edit keeps the text before it, so it can be undone, and
// an edited text is marked as the Dispatcher's. A new result or a new Today pass replaces the text and its edits.
import { EDITS_KEPT, NOTE_MAX, noteFor, topicKey, topicSig, type DayNotes, type Digest, type TopicNote } from './today';
import { ACTIVE } from './taskStatus';
import type { Task, TextEdit } from './types';

/** An edit's text as kept: one line, spaces collapsed; an error when it is empty or too long. */
export function editText(v: unknown): { text: string } | { error: string } {
  const text = String(v ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return { error: 'The text is empty.' };
  if (text.length > NOTE_MAX) return { error: `The text is ${text.length} characters; at most ${NOTE_MAX}.` };
  return { text };
}

const push = (edits: readonly TextEdit[] | undefined, was: string | null, at: string) => [...(edits ?? []), { was, at }].slice(-EDITS_KEPT);

export type SummaryChange = { summary: string | null; edits: TextEdit[] | undefined; was: string | null };

/**
 * A task's summary set to `text`, or with `text` null the edit before undone. An error when the task has not finished
 * (its result would replace the edit) or there is nothing to undo.
 */
export function editSummary(task: Pick<Task, 'id' | 'status' | 'summary' | 'summaryEdits'>, text: string | null, at: string): SummaryChange | { error: string } {
  if (ACTIVE.has(task.status)) return { error: `${task.id} is ${task.status}: its summary is written when it finishes.` };
  if (text === null) {
    const edits = [...(task.summaryEdits ?? [])];
    const last = edits.pop();
    if (!last) return { error: `${task.id}'s summary has no edit to undo.` };
    return { summary: last.was, edits: edits.length ? edits : undefined, was: task.summary };
  }
  if (text === task.summary) return { error: `${task.id}'s summary already reads so.` };
  return { summary: text, edits: push(task.summaryEdits, task.summary, at), was: task.summary };
}

export type NoteChange = { notes: DayNotes; was: string | null; now: string | null; name: string };

/**
 * A topic's summary in a day's digest set to `text` (it becomes the one the view shows, also where none was written
 * yet), or with `text` null the edit before undone (an undone first edit leaves no summary: the rows stand in).
 * `topic`: its name, any case (a task with no topic: its title or id). The edited summary stays while the topic's tasks stay as they are.
 */
export function editNote(d: Digest, notes: DayNotes | undefined, topic: string, text: string | null, at: string): NoteChange | { error: string } {
  const want = topicKey(topic);
  // A labelled topic first, then a task with none by its title, then by its id; a loop by its title or id.
  const same = d.topics.filter((x) => x.key.startsWith('l:') && topicKey(x.name) === want);
  if (same.length > 1) return { error: `Several loops are called "${topic}" on ${d.day}; name one by its id: ${same.map((x) => x.key.slice(2)).join(', ')}.` };
  const t = d.topics.find((x) => x.labelled && topicKey(x.name) === want)
    ?? d.topics.find((x) => topicKey(x.name) === want)
    ?? d.topics.find((x) => x.key.toLowerCase() === `x:${want}` || x.key.toLowerCase() === `l:${want}`);
  if (!t) return { error: `No topic "${topic}" on ${d.day}${d.topics.length ? `; its topics: ${d.topics.map((x) => x.name).join(', ')}` : ''}.` };
  const cur = noteFor(t, notes);
  const next: DayNotes = { ...notes };
  if (text === null) {
    const edits = [...(cur?.edits ?? [])];
    const last = edits.pop();
    if (!cur || !last) return { error: `The summary of "${t.name}" on ${d.day} has no edit to undo.` };
    // An earlier day's summary from before loops had their own (shared/todayLoops.ts) is kept under that topic's key.
    if (t.was) delete next[t.was.key];
    if (last.was === null) delete next[t.key];
    else {
      const n: TopicNote = { sig: topicSig(t), text: last.was, at };
      if (edits.length) n.edits = edits;
      next[t.key] = n;
    }
    return { notes: next, was: cur.text, now: last.was, name: t.name };
  }
  if (cur?.text === text) return { error: `The summary of "${t.name}" already reads so.` };
  next[t.key] = { sig: topicSig(t), text, at, edits: push(cur?.edits, cur?.text ?? null, at) };
  return { notes: next, was: cur?.text ?? null, now: text, name: t.name };
}

// The Today view's summaries (T-0444): one quick model pass for the topics of a day whose tasks changed since their
// summary was written, kept in the state file by day. What a topic is and when it is stale is in shared/today.ts.
import { automations } from './automations';
import { fakeMode } from './fake';
import { helperQuery, type HelperAsk } from './helperQuery';
import { langName } from './i18n';
import { log } from './log';
import { store } from './store';
import { NOTE_SCHEMA, TODAY_MODEL, applyNotes, askedTopics, changesOf, needsChange, cleanNotes, notePrompt, noteSystem, recentAreas, staleTopics, topicSig, type DayNotes, type Topic } from '../shared/today';
import { dayWork } from '../shared/todayLoops';

/** A pass takes at most this long; the results stand in after it. */
const PASS_MS = 60_000;

/** The pass running for a day, so a second ask waits for it instead of paying twice. */
const running = new Map<string, Promise<DayNotes>>();
/** The signatures a pass failed for, by day and topic: not asked again until they change or the user asks. */
const failed = new Map<string, string>();
/** E2e: the topics each fake pass was asked for, and how many passes from now fail. Unit tests: `meanwhile` runs while the model writes. */
export const fakeToday = { asked: [] as string[][], fail: 0, failRead: 0, meanwhile: null as (() => void) | null };

/** A day's summaries as saved. */
export function dayNotes(day: string): DayNotes {
  return cleanNotes(store.data.today, new Date())[String(day)] ?? {};
}

/** The window's read of a day's summaries. E2e: the next `failRead` reads fail, as a broken state would make them. */
export function readNotes(day: string): DayNotes {
  if (fakeMode() && fakeToday.failRead > 0) { fakeToday.failRead--; throw new Error('The summaries could not be read (e2e)'); }
  return dayNotes(day);
}

/**
 * Writes the summaries of a day's topics that changed (every topic with a result, with `force`) and returns the day's
 * summaries. With no account, or when the pass fails, the ones saved come back and the view shows the results instead.
 */
export function summarizeDay(day: string, force = false, model?: HelperAsk, limitMs = PASS_MS): Promise<DayNotes> {
  day = String(day);
  const was = running.get(day);
  // Summarize again during a pass that was not forced: once it ends, a forced one follows.
  if (was) return force ? was.then(() => summarizeDay(day, true, model, limitMs)) : was;
  const p = pass(day, force, model, limitMs).finally(() => running.delete(day));
  running.set(day, p);
  return p;
}

async function pass(day: string, force: boolean, model: HelperAsk | undefined, limitMs: number): Promise<DayNotes> {
  const now = new Date();
  const notes = dayNotes(day);
  const digest = dayWork(store.data.tasks, day, now, automations.loops());
  const stale = askedTopics(staleTopics(digest, notes, force).filter((t) => force || failed.get(`${day}|${t.key}`) !== topicSig(t)));
  if (!stale.length) return notes;
  let answer: unknown = null;
  try {
    answer = fakeMode() ? fakeAnswer(stale) : await ask(stale, model, limitMs);
  } catch (e) {
    log.warn('today: summary', (e as Error).message);
  }
  // Onto the summaries saved now: an edit made during the pass (edit_summary) stays.
  const next = applyNotes(dayNotes(day), stale, answer, now.toISOString(), force, notes);
  // Each task's change (T-0514), on the task itself: the view reads it from the state.
  const changes = changesOf(stale, answer);
  for (const [id, change] of changes) {
    const x = store.task(id);
    if (x) x.change = change;
  }
  // A pass that left a task with a result without its change failed for that topic too: not asked again by itself.
  for (const t of stale) {
    if (next[t.key]?.sig === topicSig(t) && !t.tasks.some((x) => !!x.summary?.trim() && !changes.has(x.id) && needsChange(x))) failed.delete(`${day}|${t.key}`);
    else failed.set(`${day}|${t.key}`, topicSig(t));
  }
  // Saved with the other days still kept; days past NOTES_KEPT_DAYS go.
  store.data.today = { ...cleanNotes(store.data.today, now), [day]: next };
  store.changed();
  return next;
}

/** Fake agents: a summary that names its tasks, so a flow can follow it to a Worker. */
function fakeAnswer(topics: Topic[]) {
  fakeToday.asked.push(topics.map((t) => t.name));
  if (fakeToday.fail > 0) {
    fakeToday.fail--;
    throw new Error('fake summary failed');
  }
  const answer = {
    topics: topics.map((t) => ({
      key: t.key,
      text: `Summary of ${t.name}: ${[...t.tasks].reverse().map((x) => x.id).join(', ')}.`,
      tasks: t.tasks.map((x) => ({ id: x.id, area: x.area || t.name, what: `Update ${(x.area || t.name).toLowerCase()}` })),
    })),
  };
  fakeToday.meanwhile?.();
  return answer;
}

function ask(topics: Topic[], model: HelperAsk | undefined, limitMs: number): Promise<unknown> {
  return helperQuery({
    name: 'today: summary',
    // Each repository's area names in use, so a task's tag keeps the name its area had (T-0514).
    prompt: notePrompt(topics, recentAreas(store.data.tasks, [...new Set(topics.flatMap((t) => t.repos))], new Date())),
    model: TODAY_MODEL,
    // Its own instructions only: the tasks' results are data to sum up, not work to do.
    options: { systemPrompt: noteSystem(langName()) },
    schema: NOTE_SCHEMA,
    limitMs,
    ask: model,
  });
}

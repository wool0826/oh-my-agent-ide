import { card, esc } from './tgMessage';
import type { Decision, DecisionOption, ShellScript } from './types';

/**
 * notify_user, run_script and withdraw_decision / update_decision (T-0486): what the Dispatcher may tell the user
 * outside a card, which saved script a card may run, and which of its cards it may take back or change.
 */

/** notify_user: at most this many notes in an hour. */
export const NOTIFY_PER_HOUR = 3;
/** The same note again within this long is not sent again. */
export const NOTIFY_SAME_MS = 6 * 3600_000;
/** A note longer than this is cut; it is a short message, not a report. */
export const NOTIFY_MAX = 600;

export interface SentNote { at: number; key: string }

/** The same words with other spacing, case or punctuation at the end are the same note. */
export const noteKey = (text: string): string => text.toLowerCase().replace(/\s+/g, ' ').replace(/[.!?。…\s]+$/u, '').trim();

/** Whether a note may go now: once for the same words, and a few in an hour. */
export function notifyVerdict(sent: readonly SentNote[], text: string, now: number): { ok: true } | { ok: false; why: string } {
  const key = noteKey(text);
  if (!key) return { ok: false, why: 'The note is empty.' };
  const same = sent.find((s) => s.key === key && now - s.at < NOTIFY_SAME_MS);
  if (same) return { ok: false, why: `The user was already told this ${Math.max(1, Math.round((now - same.at) / 60_000))} min ago; it is not sent again.` };
  const hour = sent.filter((s) => now - s.at < 3600_000);
  if (hour.length >= NOTIFY_PER_HOUR) {
    const free = Math.ceil((hour[0]!.at + 3600_000 - now) / 60_000);
    return { ok: false, why: `${NOTIFY_PER_HOUR} notes went to the user in the last hour; the next can go in ${free} min. Put it in your next reply instead, or in a decision card if the user must act.` };
  }
  return { ok: true };
}

/** The notes kept for the limit: those of the last six hours. */
export const keepNotes = (sent: readonly SentNote[], now: number): SentNote[] => sent.filter((s) => now - s.at < NOTIFY_SAME_MS);

/** The note as the chat shows it: its words, then each link on a line. */
export function noteText(text: string, links: readonly string[] = []): string {
  const body = text.trim().slice(0, NOTIFY_MAX);
  return [body, ...links.map((l) => l.trim()).filter(Boolean)].join('\n');
}

/** The note on the phone: its first line in bold, the rest quoted, and its links. */
export function noteMessage(text: string, links: readonly string[] = []): string {
  const [first = '', ...rest] = text.trim().slice(0, NOTIFY_MAX).split('\n');
  const rows = links.map((l) => l.trim()).filter(Boolean).map((l) => (/^https?:\/\//i.test(l) ? `<a href="${esc(l)}">${esc(l)}</a>` : `<code>${esc(l)}</code>`));
  return card({ icon: '🔔', title: first, quote: rest.join('\n'), rows });
}

/** A saved script the Dispatcher asked to run, as the card shows it; it runs only as it was shown. */
export type ScriptAsk = Pick<ShellScript, 'id' | 'name' | 'repo' | 'cmd'>;

/**
 * The saved script run_script names: by its name (any case) where it runs (a repository, '' for the IDE home). With
 * no repo, a name only one script has is enough. Only saved scripts: never a command of the Dispatcher's own.
 */
export function findScript(scripts: readonly ShellScript[], name: string, repo?: string | null): { script: ShellScript } | { error: string } {
  const want = name.trim().toLowerCase();
  const named = scripts.filter((s) => s.name.trim().toLowerCase() === want);
  const where = repo === undefined || repo === null ? null : repo.trim();
  const hits = where === null ? named : named.filter((s) => s.repo.toLowerCase() === where.toLowerCase());
  if (hits.length === 1) return { script: hits[0]! };
  const list = scripts.map((s) => `"${s.name}" (${s.repo || 'IDE home'})`).join(', ');
  if (hits.length > 1) return { error: `Several saved scripts are named "${name.trim()}": ${hits.map((s) => s.repo || 'IDE home').join(', ')}. Pass repo.` };
  return { error: `No saved script "${name.trim()}"${where !== null ? ` in ${where || 'the IDE home'}` : ''}. run_script runs only the user's saved scripts${list ? `: ${list}` : '; there are none'}.` };
}

/** What a run_script card's answer does: run the script as shown, nothing (declined), or nothing because it changed. */
export function scriptAnswer(ask: ScriptAsk, answer: string, runLabel: string, now: ShellScript | undefined): 'run' | 'declined' | 'changed' {
  if (answer !== runLabel) return 'declined';
  // The command the user approved is the one shown: a script edited or removed since asks again.
  if (!now || now.cmd !== ask.cmd || now.repo !== ask.repo) return 'changed';
  return 'run';
}

type Card = Pick<Decision, 'id' | 'source' | 'status'> & Partial<Pick<Decision, 'away' | 'appUpdate' | 'mergeHold' | 'fullRun' | 'loopStart' | 'change'>> & { script?: ScriptAsk | null };

/** Why the Dispatcher cannot withdraw or change this card, or null: only its own open cards. */
export function cardRefusal(d: Card | undefined, id: string, edit = false): string | null {
  if (!d || d.source !== 'dispatcher') return `No decision card of yours is ${id}.`;
  if (d.status !== 'pending') return `${id} is already answered; it cannot be ${edit ? 'changed' : 'withdrawn'}.`;
  // The approval is for the command the card shows: a new command is a new card.
  // Away is judging it now (T-0316): its answer would be for the options it read.
  if (edit && d.away?.judging) return `${id} is being decided for the away user right now; wait for that answer, then post a new card if needed.`;
  if (edit && d.script) return `${id} asks to run a saved script; withdraw it and call run_script again instead.`;
  if (edit && d.appUpdate) return `${id} asks to update the app; withdraw it and call update_app again instead.`;
  if (edit && d.loopStart) return `${id} is a loop's start card; call start_loop again for ${d.loopStart.repo} to change it.`;
  if (edit && d.change) return `${id} asks to put exactly what it shows in place; withdraw it and call the same tool again instead.`;
  if (d.mergeHold) return `${id} is the merge queue's card about a held merge; only the user's own answer on it settles it. Leave it open.`;
  if (d.fullRun) return `${id} is the app's card about a full run that did not finish; only the user's own answer on it settles it. Leave it open.`;
  return null;
}

export interface CardEdit { question?: string; options?: string[]; recommended?: string; context?: string }

/**
 * The fields update_decision changes: the question, the options (the recommended one first, shared/recommend.ts
 * ranks them) and the background. Fields left out stay as they are; a recommendation alone re-marks the options.
 */
export function editedCard(d: Pick<Decision, 'title' | 'detail' | 'options'> & Partial<Pick<Decision, 'parts'>>, e: CardEdit, rank: (o: DecisionOption[], rec?: string) => DecisionOption[]): { title: string; detail: string; options: DecisionOption[] } | { error: string } {
  const title = e.question?.trim() || d.title;
  // A card with several questions (T-0500) keeps its questions: only its title and background change.
  if (d.parts?.length) {
    if (e.options || e.recommended?.trim()) return { error: 'This card asks several questions; options and recommended cannot change. Withdraw it and ask again.' };
    return { title, detail: e.context ?? d.detail, options: [] };
  }
  const labels = e.options ? e.options.map((o) => o.trim()).filter(Boolean) : d.options.map((o) => o.label);
  if (labels.length < 2 || labels.length > 4) return { error: 'A card has 2 to 4 options.' };
  const rec = e.recommended?.trim() ?? (e.options ? undefined : d.options.find((o) => o.recommended)?.label);
  if (e.recommended?.trim() && !labels.includes(e.recommended.trim())) return { error: `"recommended" must be one of the options: ${labels.join(', ')}.` };
  const kept = new Map(d.options.map((o) => [o.label, o.description]));
  const options = rank(labels.map((label) => ({ label, ...(kept.get(label) ? { description: kept.get(label) } : {}) })), rec);
  return { title, detail: e.context ?? d.detail, options };
}

/** close_decision refuses a run_script, update_app or start_loop card, and one that asks for a change (T-0881): only the user's own press on it answers, never words passed on. */
export const closeRefusal = (d: Card, id: string): string | null =>
  d.script ? `${id} asks to run a saved script; only the user's own Run press on the card answers it. Leave it open.`
  : d.appUpdate ? `${id} asks to update the app; only the user's own press on the card answers it. Leave it open.`
  : d.loopStart ? `${id} asks to start a loop; only the user's own press on the card starts it. Leave it open; withdraw it when they no longer want the loop.`
  : d.change ? `${id} asks to save, remove or change something; only the user's own press on the card answers it. Leave it open.`
  : d.mergeHold ? `${id} asks ${d.mergeHold.kind === 'unfinished' ? 'what to do with a merge whose checks did not finish twice' : `whether to merge a PR whose ${d.mergeHold.kind === 'e2e' ? 'e2e files could not be run' : 'screens could not be compared'}`}; only the user's own press on the card answers it. Leave it open.`
  : d.fullRun ? `${id} asks what to do with a full run that did not finish; only the user's own press on the card answers it. Leave it open.` : null;

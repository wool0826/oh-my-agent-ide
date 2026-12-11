// The user's open decisions that belong to one Worker: its questions, permission requests and plans.
// The Worker view shows them; the Worker composer answers a question or a plan only when it says so above the text.
// Shared by the main process (which answers) and the renderer (which shows them).

import type { Decision } from './types';

/** Pending decisions this Worker waits on, oldest first. The Dispatcher's own questions are never a Worker's. */
export function workerDecisions(decisions: Decision[], workerId: string | null | undefined): Decision[] {
  if (!workerId) return [];
  return decisions.filter((d) => d.status === 'pending' && d.workerId === workerId && d.source !== 'dispatcher');
}

/**
 * A card that holds up the Worker's turn until it is answered: a permission request, a plan, or a question the Worker
 * asked. A bot proposal (its builder's turn already ended) and the PR monitor's CI question (no turn asked it) do not.
 */
export function blocksTurn(d: Pick<Decision, 'source' | 'kind'>): boolean {
  return d.source === 'permission' || d.source === 'plan' || (d.source === 'question' && !d.kind);
}

/** The Worker's open cards that hold up its turn: while one is left, it and its task stay waiting. */
export function turnDecisions(decisions: Decision[], workerId: string | null | undefined): Decision[] {
  return workerDecisions(decisions, workerId).filter(blocksTurn);
}

/**
 * Cards from the last run withdrawn at start: the Workers ask again as they continue. The Dispatcher's own questions
 * and bot proposals stay, since nothing would ask them again (the PR monitor's CI question is resumed by prmonitor).
 */
export function withdrawnAtStart(d: Pick<Decision, 'status' | 'source'>): boolean {
  return d.status === 'pending' && d.source !== 'dispatcher' && d.source !== 'bot';
}

/**
 * What the Worker composer answers (M7): the oldest open question or plan, unless the user chose to send a normal
 * message instead. A permission or a bot proposal is never answered by typed text; their buttons are (a word to the
 * builder would reject its proposal, T-0321).
 * `asMessage`: the decision ids the user switched to a normal message for.
 */
export function composerAnswers(open: Decision[], asMessage: ReadonlySet<string>): Decision | null {
  return open.find((d) => typedAnswer(d) && !asMessage.has(d.id)) ?? null;
}

/** A decision text from the composer may answer: a question or a plan. */
const typedAnswer = (d: Decision) => d.source !== 'permission' && d.source !== 'bot';

/**
 * The decision a message sent from the Worker composer answers: only the one the composer showed it would answer,
 * still open, of that Worker, and not a permission or a bot proposal. Anything else goes to the Worker as a normal message.
 */
export function answerTarget(decisions: Decision[], workerId: string, answerId: string | null | undefined): Decision | null {
  if (!answerId) return null;
  return workerDecisions(decisions, workerId).find((d) => d.id === answerId && typedAnswer(d)) ?? null;
}

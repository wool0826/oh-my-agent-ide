// The Dispatcher's work pane (chat option C, T-0254): the thread keeps the words and the cards; the tasks handed out
// and the answers given for the user are one-line chips that open their item on the rail beside it. Events are lines
// on the chat's own rail since T-0266.

import { needsUser, type EvItem } from './chatEvents';
import { HANDOUT_ORDER, type HandoutState } from './handouts';

/** The rail items the chips open. */
export type PaneTab = 'tasks' | 'answers';

/**
 * An event run in the thread split: what does not need the user is a line on the chat's rail;
 * what needs the user (a failure, a usage limit, an error) and where a new conversation starts stay rows under it.
 */
export function chipSplit<T extends EvItem>(lines: T[]): { calm: T[]; need: T[] } {
  const row = (c: T) => needsUser(c) || c.ev?.k === 'cleared';
  return { calm: lines.filter((c) => !row(c)), need: lines.filter(row) };
}

/**
 * The tasks of the pane in the order to look at them: what needs the user, failed, running, waiting, finished,
 * stopped; newest first within each.
 */
export function paneTaskOrder<T extends { st: HandoutState; at: string }>(rows: T[]): T[] {
  const rank = (s: HandoutState) => HANDOUT_ORDER.indexOf(s);
  return rows.slice().sort((a, b) => rank(a.st) - rank(b.st) || Date.parse(b.at) - Date.parse(a.at));
}

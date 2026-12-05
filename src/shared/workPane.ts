// The Dispatcher's thread (chat option C, T-0254): the thread keeps the words and the cards; the answers given for the
// user are one-line chips that open their item on the rail beside it. Events are lines on the chat's own rail since
// T-0266, the tasks handed out lines of their own since T-0273.

import { needsUser, type EvItem } from './chatEvents';

/**
 * An event run in the thread split: what does not need the user is a line on the chat's rail;
 * what needs the user (a failure, a usage limit, an error) and where a new conversation starts stay rows under it.
 */
export function chipSplit<T extends EvItem>(lines: T[]): { calm: T[]; need: T[] } {
  const row = (c: T) => needsUser(c) || c.ev?.k === 'cleared';
  return { calm: lines.filter((c) => !row(c)), need: lines.filter(row) };
}

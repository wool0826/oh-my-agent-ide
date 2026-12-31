// What the board tools that change something of the user's share (T-0881): the user's word a turn of its own needs, and
// what they say of a card.
import { z } from 'zod';
import { store } from '../../store';
import { userTexts, wordRefusal } from '../../../shared/loops';
import { ok, fail } from './reply';
import type { Dispatcher } from '../dispatcher';

export const userSaid = z.string().optional().describe('Only in a turn the user did not start: their exact words that ask for this.');

/** Why `what` may not be done in this turn, or null: a turn the user did not start needs their quoted words, away or not. */
export const needsWord = (d: Dispatcher, said: string | undefined, what: string): string | null =>
  wordRefusal({ auto: d.autoTurn() || d.runs.active, userSaid: said, userTexts: userTexts(store.data.chat) }, what);

/** Runs a tool's work; what it throws is the tool's error. */
export const attempt = async (fn: () => string | Promise<string>) => {
  try { return ok(await fn()); } catch (e) { return fail((e as Error).message); }
};

export const cardSaid = (r: { id: string; again?: boolean }, what: string): string =>
  `${r.again ? `Card ${r.id} already asks` : `Card ${r.id} asks`} the user to ${what}. Nothing of it is done until they press it; you hear their answer.`;

export const noRepo = (name: string): string => `No registered repository named "${name}". Registered: ${store.data.repos.map((r) => r.name).join(', ') || 'none'}.`;

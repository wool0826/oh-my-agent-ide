// When the Settings sheet is drawn again for an account update (F12 of T-0384). Usage is read every few minutes and
// changes only what an account's card shows, so a reading patches the cards; the sheet is drawn again only for what
// changes it as a whole (an account added, removed, renamed, switched off, its plan), and keeps what is typed into it.

import type { AccountView } from './types';

/** What a usage reading changes on an account: its card's meters and state, nothing else in the sheet. */
export const CARD_ONLY: readonly (keyof AccountView)[] = ['fiveHour', 'sevenDay', 'usageUpdatedAt', 'usageSource', 'usageBackoffUntil', 'pace', 'limited', 'limitedUntil', 'lastError'];

/** The accounts as the whole sheet reads them: a change here draws it again. */
export function sheetKey(accounts: readonly AccountView[], setupNeeded: boolean): string {
  return JSON.stringify(accounts.map((a) => Object.fromEntries(Object.entries(a).filter(([k]) => !(CARD_ONLY as readonly string[]).includes(k))))) + setupNeeded;
}

/** The accounts as their cards read them: a change here only patches the cards. */
export function cardsKey(accounts: readonly AccountView[]): string {
  return JSON.stringify(accounts);
}

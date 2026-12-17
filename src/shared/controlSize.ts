/**
 * Control sizes by place (T-0433, UI audit C9–C11, option B of T-0425): two sizes only. A control in a row, a card, a
 * list or a popup is 28 (--ctl-row); one in a pane's head, the composer, or a Settings or dialog foot is 32
 * (--ctl-bar). A ✕ or ↕ inside a field or a chip is a 20 mark whose hit area reaches 24 (--ctl-mark).
 */

/** Where a control sits. */
export type CtlPlace = 'row' | 'pop' | 'head' | 'set' | 'field';
export type CtlSize = 'md' | 'lg' | 'mark';

export const CTL_SIZE: Record<CtlPlace, CtlSize> = { row: 'md', pop: 'md', head: 'lg', set: 'lg', field: 'mark' };

/** The classes of an icon-only button at `place`: ghost everywhere but a pane's head and Settings or a dialog foot (set), unless `ghost` says. */
export function iconBtnCls(place: CtlPlace = 'row', ghost?: boolean): string {
  const size = CTL_SIZE[place];
  const quiet = ghost ?? (place !== 'head' && place !== 'set');
  return ['btn btn-icon', size === 'lg' ? 'btn-lg' : size === 'mark' ? 'btn-mark' : '', quiet ? 'btn-ghost' : ''].filter(Boolean).join(' ');
}

/** The class a dropdown trigger adds at `place`: the compact one in a row or popup, none in Settings' own lines. */
export function ddCls(place: CtlPlace = 'set'): string {
  return place === 'row' || place === 'pop' ? 'dd-sm' : '';
}

/** What a press-twice ask does when pressed again: a merge goes ahead, anything else removes. */
export type SureKind = 'del' | 'go';

/** The classes of a button armed by its first press (UI audit C2): one look everywhere, the same size as before,
 *  filled red to remove or green to merge. Unarmed it adds nothing. */
export function sureCls(on: boolean, kind: SureKind = 'del'): string {
  return !on ? '' : kind === 'go' ? 'sure sure-go' : 'sure';
}

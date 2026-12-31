// Settings the window is saving (T-0898). The window shows a new value before the main process has it, and a state made
// before that save can still arrive: the values being saved are laid over it, so it does not take them back.
import type { AppState, SettingsView } from './types';

/** One save: its values, and the number of the last state message made before it was done (null: no answer yet). */
export interface SettingsSave { patch: Partial<SettingsView>; seq: number | null }

export class SettingsSaves {
  private open: SettingsSave[] = [];

  begin(patch: Partial<SettingsView>): SettingsSave {
    const s = { patch, seq: null };
    this.open.push(s);
    return s;
  }

  /** Saved: every state message numbered after `seq` has it. */
  saved(s: SettingsSave, seq: number) { s.seq = seq; }

  /** Not saved: a state counts as it comes again. */
  failed(s: SettingsSave) { this.open = this.open.filter((x) => x !== s); }

  /** The state of message `seq` with the saves it was made before; the very same state when there are none. */
  over(state: AppState, seq: number): AppState {
    this.open = this.open.filter((s) => s.seq === null || seq <= s.seq);
    return this.open.length ? { ...state, settings: Object.assign({}, state.settings, ...this.open.map((s) => s.patch)) } : state;
  }
}

// How a setting shows on the Settings screen (T-0639): the columns a row of shared/settingsTable.ts adds for it. The
// screen draws the row and reads it back from them (ui/settingsRows.ts); only what is special is written there by hand.
import type { Key } from './i18n';
import type { Pane } from './settingsPanes';

/**
 * The groups of rows, as `<pane>.<group>`. A group shows its settings in the order of the table; its heading and the
 * rows that are no settings are the pane's (ui/settings.ts).
 */
export const SECTIONS = [
  'accounts.warn', 'accounts.budget',
  'models.dispatcher', 'models.workers',
  'workers.run', 'workers.review',
  'permissions.ask',
  'workspace.folders', 'workspace.open', 'workspace.shell',
  'general.app',
  'display.look', 'display.mascot',
  'alerts.notices', 'alerts.sounds',
  'voice.input', 'voice.engine',
  'memory.ide', 'memory.claude',
  'integrations.github', 'integrations.jira', 'integrations.claude',
  'about.updates',
] as const satisfies readonly `${Pane}.${string}`[];
export type Section = (typeof SECTIONS)[number];

/** A label of the dictionaries, or a text that is the same in every language ("80%", "English"). */
export type Words = Key | { text: string };

export interface Choice { value: string; label: Words }

/** The choices for `values`, each named by `label`. */
export const choices = <T extends string | number>(values: readonly T[], label: (v: T) => Words): Choice[] =>
  values.map((v) => ({ value: String(v), label: label(v) }));

export type Control =
  | { control: 'switch' }
  /** One of a few. `change`: its `data-change`, for a choice that shows or hides something at once (ui/events.ts). */
  | { control: 'seg'; options: readonly Choice[]; change?: string }
  /** A number with - and +. With a unit ("min"), 0 reads as `zero` ("Never" when left out). `max`: 'cores' is as many as the computer has. */
  | { control: 'step'; min: number; max: number | 'cores'; unit?: Key; zero?: Key }
  /** 0 to 100. */
  | { control: 'slider' }
  /** A typed text. `code`: an address or a name, without the spelling marks and the suggestions. */
  | { control: 'text'; placeholder?: Words; code?: boolean }
  /** A model of the accounts. */
  | { control: 'model' }
  /** Drawn by hand by its pane, which gives the field the row's `id`; read like any other. */
  | { control: 'own' };

export type SettingRow<T> = Control & {
  /** The id of the field in the page. */
  id: string;
  section: Section;
  label: Key;
  /** The control's own name for a screen reader, where the label alone does not say it. */
  name?: Words;
  /** Classes of the row: `wrap` puts a wide control under its label in a narrow window. */
  cls?: string;
  /** The switch (its setting) this one counts under: while that is off, the row is dimmed and does not answer. */
  needs?: string;
  /** What the field asks for, when that is more than its cleaned text: `saved` is the setting in use. */
  read?: (typed: string, saved: T) => T;
};

/** The highest number of a stepper on a computer with `cores` logical processors. */
export const stepMax = (max: number | 'cores', cores: number) => (max === 'cores' ? cores : max);

/** The company GitHub host keeps only the host name: no scheme, path or capitals. */
export const hostOnly = (v: string) => v.trim().replace(/^[a-z]+:\/\//i, '').replace(/[/?#].*$/, '').toLowerCase();

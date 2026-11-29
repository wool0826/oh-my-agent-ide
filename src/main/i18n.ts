import { loadSettings } from './settings';
import { tr, type Key } from '../shared/i18n';
import { clockText } from '../shared/clockText';

/** Translate with the language chosen in settings. */
export function t(key: Key, vars?: Record<string, string | number>) {
  return tr(loadSettings().language, key, vars);
}

/** A time for messages and notifications in the UI language and local zone: the time today, with the weekday or date otherwise (shared/clockText.ts). */
export function whenText(ms: number) {
  return clockText(ms, { locale: loadSettings().language === 'ko' ? 'ko-KR' : 'en-US' });
}

/** When the usage limit holding every account resets, for messages. */
export function limitResetText(at: number | null) {
  return whenText(at ?? Date.now() + 30 * 60_000);
}

/** Name of the UI language, for telling agents which language to write in. */
export function langName() {
  return loadSettings().language === 'ko' ? 'Korean' : 'English';
}

// The model of the small Claude Code helpers (T-0530): the self-reviewer, the advisor, the answer-for-you check, the
// memory suggestion and tidy, the export page and the permission guess. They run on a lighter model than the
// Dispatcher's or the Workers', which do the real work. Shared so the rule can be tested without the app.

import { providerOf } from './models';
import type { ModelInfo } from './types';

/** light: a judgement or a page of text (Sonnet). trivial: a phrase or two from what is given (Haiku). */
export type HelperJob = 'light' | 'trivial';

export const HELPER_MODELS: Record<HelperJob, string> = { light: 'claude-sonnet-5-5', trivial: 'claude-haiku-5-5' };
const FAMILY: Record<HelperJob, RegExp> = { light: /sonnet/i, trivial: /haiku/i };

/**
 * The helper's model: HELPER_MODELS[job] when the accounts list it (or no list is known yet), else the newest model of
 * the same family they list (for a trivial job, then the light pick), else `fallback` (a Claude model from the settings, which the accounts run).
 */
export function pickHelperModel(job: HelperJob, models: readonly ModelInfo[], fallback: string): string {
  const claude = models.filter((m) => providerOf(m.id, models) === 'claude');
  if (!claude.length || claude.some((m) => m.id === HELPER_MODELS[job])) return HELPER_MODELS[job];
  const newest = (re: RegExp) => [...claude].filter((m) => re.test(m.id)).sort((a, b) => b.created.localeCompare(a.created))[0]?.id;
  // A trivial job with no Haiku listed takes a light one before the heavier settings model.
  return newest(FAMILY[job]) ?? (job === 'trivial' ? pickHelperModel('light', models, fallback) : fallback);
}

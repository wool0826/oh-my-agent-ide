// The update chip in the top strip (T-0550, item 11 of T-0544): an update was only a dot on the gear, in the place of
// the settings-problem dot. The chip says there is one and how far it is, and leads to the restart.

import { BUILD_STEPS } from './selfBuild';
import { checkFailed, mayApply, type UpdateView } from './update';

export interface UpdateChip {
  icon: 's-import' | 's-refresh' | 's-alert';
  /** The short text beside the icon: the version, main's commits, the build's step or the download's percent. */
  label: string;
  tone: 'accent' | 'danger' | 'neutral';
  /** A press restarts into the update now; otherwise it opens Settings > About, where the update's rows are. */
  apply: boolean;
}

/** The chip for the update as the window shows it, or null when there is nothing to say (none found, checking). A check that failed is said (T-0571). */
export function updateChip(u: UpdateView | null | undefined): UpdateChip | null {
  if (!u) return null;
  const v = u.version ? `v${u.version}` : '';
  switch (u.state) {
    case 'behind': return { icon: 's-import', label: u.commits != null ? `main +${u.commits}` : 'main', tone: 'accent', apply: false };
    case 'building': return { icon: 's-import', label: `${Math.min(Math.max(u.step ?? 1, 1), BUILD_STEPS.length)}/${BUILD_STEPS.length}`, tone: 'neutral', apply: false };
    case 'downloading': return { icon: 's-import', label: `${Math.round(Math.min(Math.max(u.percent, 0), 100))}%`, tone: 'neutral', apply: false };
    case 'ready': return { icon: 's-refresh', label: v, tone: 'accent', apply: mayApply(u.state, u.blockers ?? { workers: 0, queued: 0, dispatcher: false }) };
    case 'link': return v ? { icon: 's-import', label: v, tone: 'accent', apply: false } : null;
    // A failed download names its version; a failed check of main has none (as Settings > About says it).
    case 'failed': return v || (u.source === 'main' && !u.url) ? { icon: 's-alert', label: v, tone: 'danger', apply: false } : null;
    case 'buildFailed': return { icon: 's-alert', label: v, tone: 'danger', apply: false };
    default: return checkFailed(u) ? { icon: 's-alert', label: '', tone: 'danger', apply: false } : null;
  }
}

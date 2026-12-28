// What each icon means (T-0398, UI audit T-0384 section 6): one meaning an icon, one icon a meaning. The shapes are in
// shared/icons.ts; this file says which of them a screen picks for a view or an action.

import type { View } from './history';

/** The icon of each view, the same on the toolbar tabs, in the command palette and on the view's own empty state. */
export const VIEW_ICON: Record<View, string> = {
  chat: 's-chat',
  worker: 's-cpu',
  bots: 's-bot',
  repo: 'e-repo',
  memory: 's-brain',
  board: 's-board',
  monitor: 's-pulse',
  today: 's-tick',
};

/**
 * Ids that draw the same shape as another one, kept so older names (chat event glyphs, status glyphs) still draw: the
 * sprite makes each a copy of its target, so a shape is written once.
 */
export const ICON_ALIAS: Record<string, string> = {
  's-stop16': 's-stop',
  'e-stop': 's-stop',
  's-pencil': 's-edit',
  'g-pr': 's-pr',
  'e-check': 's-tick',
  'g-done': 's-tick',
  'g-err': 's-x',
  'e-started': 's-play',
  'e-branch': 's-branch',
  'e-merged': 's-merge',
  'g-arch': 's-arch',
  'g-box': 's-box',
  'g-wait': 'e-queued',
  'g-pause': 'e-pause',
  'e-alert': 's-alert',
  'e-refresh': 's-refresh',
  'e-memory': 's-brain',
  'g-sleep': 's-sleep',
};

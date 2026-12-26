// The Settings window's categories (T-0368): a flat list of panes under sidebar headings, as in macOS System Settings.
// Which pane a setting lives in is the section of its row (shared/settingsTable.ts); the saved settings do not know panes.
import type { Key } from './i18n';

/** A group of the sidebar. `info` has no heading: its one pane stands apart at the end. */
export type PaneGroup = 'ai' | 'work' | 'app' | 'links' | 'info';

export const PANE_GROUPS: readonly { id: PaneGroup; key: Key | null }[] = [
  { id: 'ai', key: 'set.grpAi' },
  { id: 'work', key: 'set.grpWork' },
  { id: 'app', key: 'set.grpApp' },
  { id: 'links', key: 'set.grpLinks' },
  { id: 'info', key: null },
];

export const PANES = [
  { id: 'accounts', group: 'ai', key: 'set.accounts', glyph: 's-person' },
  { id: 'ollama', group: 'ai', key: 'set.ollama', glyph: 's-box' },
  { id: 'models', group: 'ai', key: 'set.models', glyph: 's-cpu' },
  { id: 'workers', group: 'work', key: 'set.workers', glyph: 's-bot' },
  { id: 'permissions', group: 'work', key: 'set.permissions', glyph: 's-lock' },
  { id: 'workspace', group: 'work', key: 'set.workspace', glyph: 's-folder' },
  { id: 'general', group: 'app', key: 'set.general', glyph: 's-gear' },
  { id: 'display', group: 'app', key: 'set.display', glyph: 's-textsize' },
  { id: 'alerts', group: 'app', key: 'set.alerts', glyph: 's-bell' },
  { id: 'voice', group: 'app', key: 'set.voice', glyph: 's-mic' },
  { id: 'memory', group: 'links', key: 'set.memory', glyph: 's-brain' },
  { id: 'integrations', group: 'links', key: 'set.integrations', glyph: 's-globe' },
  { id: 'about', group: 'info', key: 'set.about', glyph: 's-doc' },
] as const satisfies readonly { id: string; group: PaneGroup; key: Key; glyph: string }[];

export type Pane = typeof PANES[number]['id'];

export const isPane = (v: unknown): v is Pane => PANES.some((p) => p.id === v);

/** The pane to open for what was asked: an unknown name (an old link, a typo) opens the first pane, never a blank window. */
export const cleanPane = (v: unknown): Pane => (isPane(v) ? v : PANES[0].id);

/** The sidebar from top to bottom: each heading (null for the group without words) with the panes under it. */
export function navGroups(): { id: PaneGroup; key: Key | null; panes: readonly (typeof PANES[number])[] }[] {
  return PANE_GROUPS.map((g) => ({ ...g, panes: PANES.filter((p) => p.group === g.id) })).filter((g) => g.panes.length);
}

/** The groups that stay while a search hides panes: those with a pane still listed under them. */
export function groupsShown(hits: readonly Pane[]): PaneGroup[] {
  return PANE_GROUPS.map((g) => g.id).filter((g) => PANES.some((p) => p.group === g && hits.includes(p.id)));
}

/** The settings search: every word of the query shows in the text, in any order and case. An empty query matches all. */
export function searchHit(q: string, text: string): boolean {
  const t = text.toLowerCase();
  return q.trim().toLowerCase().split(/\s+/).filter(Boolean).every((w) => t.includes(w));
}

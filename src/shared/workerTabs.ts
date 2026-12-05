// The Worker view's tabs (option A of item 1 in T-0261): the right sidebar leads. Its work pane has the tabs
// (Overview, Activity, Changes, Files); the centre has none and shows the conversation, or what the pane opened in it
// (a changed file's diff, the Summary) under a back button.

/** The work pane's tabs. */
export type WpTab = 'overview' | 'activity' | 'changes' | 'files';

/** The pane's tabs, left to right: Changes only for a Worker on a repository. */
export function wpTabsFor(repo: boolean): WpTab[] {
  return repo ? ['overview', 'activity', 'changes', 'files'] : ['overview', 'activity', 'files'];
}

/** The tab asked for, or Overview when it is not one this Worker has (an old name, Changes without a repository). */
export function wpTabOf(v: string | null | undefined, repo: boolean): WpTab {
  return (wpTabsFor(repo) as string[]).includes(v ?? '') ? v as WpTab : 'overview';
}

/** What the centre shows: the conversation, or a view the pane opened, which then gets a back button and its name. */
export type CentreView = 'chat' | 'changes' | 'summary';

/** The centre's view for a Worker: Changes falls back to the conversation without a repository. */
export function centreOf(v: CentreView, repo: boolean): CentreView {
  return v === 'changes' && !repo ? 'chat' : v;
}

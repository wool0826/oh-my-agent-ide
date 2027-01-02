// Which e2e files a change calls for (T-0570): the merge queue runs these on what would merge (`npm run e2e:affected`),
// and a Worker can run them first. The rules only; test/e2e/affected.mjs runs them, test/e2eAreas.test.ts covers them.
// A full run (`npm run e2e`) still runs every file.

/**
 * Each e2e file with the source it guards: a pattern on the path below src/ (a file's name, mostly). A new e2e file
 * is added here (the unit test fails until it is); a source file no pattern names still gets the smoke files.
 */
export const AREAS = {
  access: /(^|\/)(tip|roving|rove|focusKey|layer|press|controls|popup|segments|ime)\.ts$|aria|\.(css|html)$/i,
  afterMerge: /afterMerge|userPress|i18n\/repos\.ts$/i,
  away: /away/i,
  board: /(^|\/)(board|taskBoard)\.ts$|agents\/board\//i,
  bots: /bot|(^|\/)(ime|sender)\.ts$/i,
  chat: /(^|\/)(chat|thread|reply|replies|suggested|suggestedReplies|handouts|cardHold|requests|requestTurn|requestCards|requestRow|handScope|workerRefs?|titledList|htmlText|chatAnswer|chatEvents|drafts|directTurn|noopReply|followUp|paste|mentions|dispatcher|sender).ts$|agents\/dispatcher\/|ipc\/chat\.ts$|i18n\/chat\.ts$/i,
  crash: /crash/i,
  cpuLimit: /(^|\/)(cpuLimit|procTable|procTree|resources|cmdLine|mergeTests|spawnTracked)\.ts$/i,
  decisions: /decision|permission|boardAsks|changeCard|askWhy|agents\/dispatcher\/cards\.ts$|(^|\/)(brief|grants|plan|plans|questions|sure|ime)\.ts$|i18n\/chat\.ts$/i,
  events: /(^|\/)(chatEvents|thread)\.ts$/i,
  files: /(^|\/)(files|insRail|railPress|fileList|fileView|filePreview|previewFeed|secretFiles|fileExt|docChunks|codeView|lane|smallPicture|highlight|openWith|previews|attachments|attachPaths)\.ts$|i18n\/inspector\.ts$/i,
  inbox: /(^|\/)(inbox|notify|notifyRules|notifyActions|swipe|tray|trayRoom|decisionTray)\.ts$|i18n\/inspector\.ts$/i,
  layout: /(^|\/)(side|sidebar|sideRail|rail|railPress|panes|insPanes|insRail|memos|resize|panelWidth|split|fit|dock|windowState|windowPlace|keyedList)\.ts$|i18n\/sidebar\.ts$|\.(css|html)$/i,
  layers: /(^|\/)(close|closeKey|layers|popup|history)\.ts$/i,
  loops: /(^|\/)(loops|loopStart|loopCard|automations|autoRuns)\.ts$|agents\/dispatcher\/(turns|tasks|session)\.ts$/i,
  lostInput: /(^|\/)(core|history|workers|diffView|telegram|bots|voiceSettings|themeEdit|events|memory|inspector|chat|mentions|cpop)\.ts$/i,
  marks: /bookmark|(^|\/)(marks|findMarks)\.ts$/i,
  mascot: /mascot|(^|\/)(sprite|motion)\.ts$/i,
  memory: /memory|memories|lessons/i,
  mergeQueue: /merge(Queue|Side|Tests|Hold|Retry|Request|Policy)|fullRun|notice(s|Check)\.ts$|visual(Check|Gate)|queueRecovery|localMerge|localChain|localBranches|taskMerged|ci(Gate|Baseline)|prmonitor|(^|\/)(queue|queueWhy)\.ts$|i18n\/repos\.ts$/i,
  monitor: /(^|\/)(resources|sysMem|monitor)\.ts$|i18n\/monitor\.ts$/i,
  opinion: /opinion|(^|\/)(decisionParts|decisions|questions)\.ts$/i,
  overlap: /overlap/i,
  popups: /(^|\/)(popup|cpop|layer|menu|tip)\.ts$|\.(css|html)$/i,
  prs: /(^|\/)(prs|prchecks|prmonitor|prMerge|prOwner|prPoll|prComments|taskMerged|taskPrs|automations|autoRuns|issues|jira|resultCard|rerun|tryBranch|taskBranch|gitwork|repos|repoStatus|preflight|checkpoints|revert)\.ts$|i18n\/repos\.ts$/i,
  realuse: /(^|\/)(workers|session|fakeSession|store|history|exportMd)\.ts$/i,
  render: /(^|\/)(core|patch|keyedList|app)\.ts$/i,
  repos: /(^|\/)(repos|patch|keyedList|taskRefs)\.ts$|i18n\/repos\.ts$/i,
  resultPreview: /(^|\/)(resultPreview|reportLink|previewFeed|lane|smallPicture|filePreview|secretFiles|fileExt|published|previews|shotview|chat|core)\.ts$/i,
  suggested: /(^|\/)(suggested|suggestedReplies|replies|chatAnswer|thread)\.ts$/i,
  richChat: /(^|\/)(chat|core|handouts|requestCards|requestRow|handScope|workerRefs?|titledList|htmlText|markdown)\.ts$/i,
  runInput: /shell|runScreen|runInput|(^|\/)(pty|ptyHost|procs|killTree)\.ts$/i,
  search: /(^|\/)(palette|quick|quickInput|quickKey|historySearch|textSearch|jump|find)\.ts$|quick\.html$/i,
  settings: /settings|theme|(^|\/)(font|zoom|zoomKeys|controlSize|colorPick|backup|diagnostics|usage\w*|accounts|accountPin|accountPause|models|modelLimit|sounds|budget|spend\w*)\.ts$/i,
  shots: /shot/i,
  skillSuggest: /skillSuggest|skillPr|(^|\/)skills\.ts$/i,
  skills: /skill|slash/i,
  storage: /(^|\/)(store|stateFiles|stateSplit|stateSync|stateV1|migrate|atomicWrite|readRetry|snapshot)\.ts$/i,
  strip: /(^|\/)(strip|stripFit|hstrip|status|statusSummary|viewTabs)\.ts$/i,
  telegram: /telegram|(^|\/)tg\w+\.ts$|remote/i,
  terminal: /terminal|pty|shell|xterm|(^|\/)(scripts|runs|runCard|runEnv|runOutput|cmdLine|toolpath)\.ts$/i,
  today: /today|recap|retro/i,
  uiValues: /uiValues|uiExample|(^|\/)(values|example|palette)\.ts$|renderer\/example\//i,
  update: /update|selfBuild|buildStatus/i,
  voice: /voice|(^|\/)ime\.ts$/i,
  workers: /(^|\/)(workers|workerState|workerTools|workerText|workerPrompt|session|codexSession|handouts|slots|routing|taskCarry|taskEffort|taskStatus|taskPhase|steps|stepsReminder|compactInstructions|idleCompact|stall|pause|canStop|amend|queue)\.ts$|agents\/workers\/|agents\/dispatcher\/tasks\.ts$|i18n\/workers\.ts$/i,
};

/**
 * The stylesheet's area files (src/renderer/styles/<name>.css, T-0586) with the e2e files of their screens. Every
 * sheet also runs access, layout and popups (the `.css` in AREAS): those measure controls on every view, so no sheet
 * is safe without them. A sheet not named here (the shared ones: base, layout, controls, popups, motion, tip, the
 * index) runs those three alone. `features` and `refinements` hold rules of several areas.
 */
export const SHEETS = {
  sidebar: ['workers'],
  toolbar: ['strip', 'monitor', 'settings', 'away'],
  chat: ['chat', 'events', 'marks', 'richChat', 'terminal'],
  inspector: ['inbox', 'workers'],
  files: ['files', 'marks'],
  cards: ['decisions', 'inbox', 'bots', 'workers'],
  lists: ['workers', 'prs', 'memory', 'settings'],
  settings: ['settings'],
  mascot: ['mascot'],
  themes: ['settings'],
  uiValues: ['uiValues'],
  worker: ['workers', 'prs', 'shots', 'chat'],
  features: ['away', 'bots', 'chat', 'prs', 'search', 'settings', 'strip', 'workers'],
  decisions: ['decisions', 'inbox'],
  refinements: ['workers', 'chat'],
  titledList: ['chat', 'richChat'],
  resultPreview: ['resultPreview', 'files'],
  board: ['board'],
  monitor: ['monitor'],
  today: ['today'],
  todayLoops: ['today'],
  bots: ['bots', 'strip'],
  loops: ['loops', 'layout'],
  mergeSide: ['mergeQueue', 'workers'],
  skillSuggest: ['skillSuggest'],
  tray: ['inbox', 'decisions', 'chat'],
  dock: ['terminal', 'chat'],
  voice: ['voice'],
  terminal: ['terminal'],
  runcard: ['workers', 'chat', 'richChat'],
};

/**
 * The window's action modules (src/renderer/actions/<name>.ts, T-0587) with the e2e files of the views whose controls
 * they answer. Each also runs `render`, as app.ts did when it held them all, and what AREAS names for its file.
 */
export const ACTIONS = {
  frame: ['access', 'away', 'layout', 'popups', 'search', 'strip'],
  chat: ['chat', 'events', 'runInput', 'skills', 'terminal'],
  dock: ['layout', 'terminal'],
  inspector: ['inbox', 'layout', 'marks', 'prs', 'terminal'],
  files: ['files', 'marks', 'shots'],
  decisions: ['decisions', 'inbox'],
  workers: ['board', 'chat', 'prs', 'workers'],
  bots: ['bots', 'strip'],
  loops: ['loops', 'decisions'],
  repos: ['afterMerge', 'mergeQueue', 'prs', 'repos', 'skills'],
  memory: ['memory', 'skills'],
  skillSuggest: ['skillSuggest'],
  settings: ['settings', 'update'],
  today: ['today'],
  monitor: ['monitor', 'settings'],
};

/**
 * The window-wide modules that came out of app.ts with them (src/renderer/ui/<name>.ts): the listeners, the keys, the
 * menus, the composer. They run `render` and the files that drive what they hold; any view can break through them, so
 * the full run before the PR stays the real check.
 */
export const WINDOW = {
  act: ['access'],
  close: ['access', 'popups', 'settings', 'terminal'],
  closeKey: ['access', 'popups', 'terminal'],
  draw: ['layout', 'strip'],
  goto: ['inbox', 'search', 'workers'],
  ctxmenu: ['files', 'popups', 'workers'],
  composer: ['chat', 'files', 'voice', 'workers'],
  session: ['layout'],
  events: ['access', 'popups', 'settings'],
  usagePop: ['monitor', 'settings'],
  keys: ['access', 'layout', 'popups', 'search'],
  segments: ['monitor', 'settings', 'today'],
  field: ['chat', 'terminal', 'workers'],
  runState: ['chat', 'terminal', 'workers'],
  drag: ['layout', 'settings', 'terminal'],
  viewParts: ['bots', 'layout', 'memory', 'repos', 'today', 'workers'],
};

/** Run with any change to the app's code: the app starts, takes a task through to its result, and keeps its state. */
export const SMOKE = ['crash', 'storage', 'realuse'];

/**
 * A change here can break any flow: every file runs. The runner and every helper beside the flows (the harness, the
 * stand-ins, the reporter), the build (with the script that joins the stylesheet), what is installed, the preload, and what every flow starts through. Not the main process's wiring, the e2e hooks or the fake agent's script: nearly a
 * third of the PRs add a line to one of them for a flow of their own (which runs, being a changed e2e file), and the
 * smoke files start the app and take a task to its result through all of them.
 * Nor the scripts beside the flows that no flow runs through (T-0699): this mapping, which only chooses the files (a
 * third of the merges ran everything, most of them for the one line a new e2e file adds here; test/e2eAreas.test.ts
 * guards it), the README's pictures and the old one-shard runner.
 */
const NO_FLOW = /^test\/e2e\/(areas|readme-shots|shard)\.mjs$/;
const EVERYTHING = /^(test\/e2e\/(?![^/]+\.e2e\.mjs$)[^/]+\.[cm]?js|test\/reporter\.mjs|build\.mjs|scripts\/stylesheet\.mjs|package\.json|package-lock\.json|src\/preload\/.*|src\/main\/paths\.ts|src\/main\/ipc\/(handle|index)\.ts)$/;
/** The app's code: what the window, the main process and both use. */
const APP = /^src\//;

/**
 * The e2e files for a list of changed paths (repository-relative), by name (`chat` for chat.e2e.mjs), in the order
 * of `all`:
 * - an e2e file that changed runs itself (the screen comparison is the screen check's own, and is left out);
 * - a change to the runner, the build or the installed packages runs everything (`all: true`);
 * - app code runs the files whose area names it, plus the smoke files; an area's sheet also runs its screens' files,
 *   and a module of the window's actions or its listeners those of its views;
 * - docs, unit tests, scripts, this mapping and the like run nothing.
 */
export function affected(changed, all = Object.keys(AREAS)) {
  const paths = changed.map((p) => p.replace(/\\/g, '/').trim()).filter(Boolean);
  if (paths.some((p) => EVERYTHING.test(p) && !NO_FLOW.test(p))) return { all: true, files: [...all] };
  const hit = new Set();
  for (const p of paths) {
    const own = /^test\/e2e\/([^/]+)\.e2e\.mjs$/.exec(p);
    if (own) { if (all.includes(own[1])) hit.add(own[1]); continue; }
    if (!APP.test(p)) continue;
    for (const s of SMOKE) hit.add(s);
    const below = p.slice('src/'.length);
    for (const [name, re] of Object.entries(AREAS)) if (re.test(below)) hit.add(name);
    const sheet = /^renderer\/styles\/([^/]+)\.css$/.exec(below);
    for (const name of (sheet && Object.hasOwn(SHEETS, sheet[1]) ? SHEETS[sheet[1]] : [])) hit.add(name);
    const part = /^renderer\/(actions|ui)\/([^/]+)\.ts$/.exec(below);
    const views = part && (part[1] === 'actions' ? ACTIONS : WINDOW);
    for (const name of (views && Object.hasOwn(views, part[2]) ? ['render', ...views[part[2]]] : [])) hit.add(name);
  }
  return { all: false, files: all.filter((n) => hit.has(n)) };
}

// Which built-in tools a Worker's Claude Code session is started with (T-0531). Every tool definition is sent with
// every request, so one the Worker's task cannot use costs on each step; changing the set rewrites the prompt cache,
// so it changes only where the cache is rewritten anyway (a new process) or the context was just compacted.

/** Built-in tools a Worker never needs (decision 88). Left out, their definitions are not re-read on every step. */
export const UNUSED_TOOLS = ['Workflow', 'ScheduleWakeup', 'ReportFindings', 'ListAgents'];

/**
 * The tools left out of a Worker session: on Windows with Git Bash found, also PowerShell (about 1.7K tokens of
 * definition). Bash runs every command a Worker needs (npm, git, gh, node) and can still call `powershell -c`;
 * without Git Bash, PowerShell may be the only shell Claude Code has, so it stays.
 */
export function workerDisallowedTools(platform: string, gitBash: boolean): string[] {
  return platform === 'win32' && gitBash ? [...UNUSED_TOOLS, 'PowerShell'] : UNUSED_TOOLS;
}

/** Words in a task that ask for the Artifact tools: publishing, reading or answering on claude.ai artifacts. */
const ARTIFACT_WORDS = /\bartifacts?\b|claude\.ai\/(?:code\/)?artifact|아티팩트|\bpublish|게시|ArtifactComments|ArtifactData/i;

/**
 * Whether a task wants the Artifact tools (about 6K tokens of definition). Every kind-other task may publish: mock-ups
 * (the Dispatcher asks for them as artifacts), reports and research (T-0540). A code task gets them when it says so or
 * is built from a mock-up, whose options it may read; else a code task never publishes unasked (the Worker prompt). The
 * claude.ai connectors (deferred, only their names are sent) stay either way.
 */
export function needsArtifacts(task: { title: string; prompt: string; kind?: 'code' | 'other'; mockupOf?: string | null } | null): boolean {
  if (!task) return false;
  return task.kind === 'other' || !!task.mockupOf || ARTIFACT_WORDS.test(`${task.title}\n${task.prompt}`);
}

/**
 * Whether a live process between turns ends so the next message resumes the session with the other Artifact setting.
 * Turned on whenever a task needs it; turned off only right after a compaction, when the cache is mostly rewritten
 * anyway, since dropping the tool from a large cached context costs more than the tool does.
 */
export function artifactSwitch(o: { running: boolean; wanted: boolean; compacted: boolean }): boolean {
  return o.running !== o.wanted && (o.wanted || o.compacted);
}

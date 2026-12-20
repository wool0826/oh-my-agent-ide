// What Workers are told in fixed words, and the limits that go with it: the messages that restart a task, the notes about plans and questions, and the tools and environment every Worker session gets.
import { langName } from '../i18n';
import { BRIEF_MAX } from '../../shared/brief';
import { type Task } from '../../shared/types';

export const RESUME_MSG = 'The app restarted and interrupted your work. First check what is already done (git status and log, a pushed branch, an open or merged PR), so nothing is done twice, then continue the task where you left off.';

export const LIMIT_RESET_MSG = 'An account can take the work again (a usage limit reset, or an account was switched on). Continue the task where you left off.';

export const SLOT_FREE_MSG = 'Continue the task where you left off.';
/** A paused task resumed (T-0494): its session was stopped mid-turn, so a command or edit may have been cut short. */
export const PAUSE_RESUME_MSG = '[Resumed] Your task was paused and is resumed now. The pause stopped your last turn, so a command, edit or push may have been cut short: check the state of your branch (git status, git log) before you go on. Continue the task where you left off.';

/** A Worker that answered a question mid-task and stopped: the answer is no task result. */
export const GO_ON_MSG ='[Dispatcher] Your answer was delivered. Go on with your task where you left off, and report it with the RESULT lines when it is done.';

/** The one reminder a Worker gets when a turn ended with neither RESULT nor BLOCKED, so its task is still open. */
export const noResultMsg = (taskId: string) => `[Dispatcher] Your turn ended without the RESULT lines, so ${taskId} is still open. If it is done, report it now with the RESULT lines (with the PR line if you opened a PR); otherwise go on with it.`;

/** The one reminder a Worker gets when its task sits open with nothing running it (sweepStalled). */
export const stallMsg = (taskId: string, min: number, shells = false) => `[Dispatcher] Your task ${taskId} is still open, but your session has been idle for ${min} min with ${shells ? 'only background commands running. If one is a server or hung, stop it and go on; if a run is still useful, say so with tell_dispatcher' : 'nothing running'}. Go on with it where you left off. If you are waiting for something, say what with tell_dispatcher; when the task is done, report it with the RESULT lines.`;

/**
 * Environment for a Worker's Claude Code process (its subagents inherit it).
 * - A 1-hour prompt cache for the main conversation, on every kind of account (T-0392, reverses decision 90's 5-minute
 *   one). Writing to it costs 2x input instead of 1.25x, but a Worker now waits 5 to 60 minutes for CI, e2e runs and
 *   subagents in 2.7% of its steps, and each such pause wrote its whole context (176K at the median) again. Replayed
 *   over 2,777 Worker steps (T-0386 data) the 1-hour cache costs about 9% less. Subagents keep Claude Code's default.
 * - No bundled skills (debug, verify, code-review, claude-api and others). Their listing is about 2,300 tokens sent
 *   with every request, and no Worker used one. The app's own skills and the repository's stay.
 */

export const WORKER_ENV = { CLAUDE_CODE_PROMPT_CACHE_TTL: '1h', CLAUDE_CODE_DISABLE_BUNDLED_SKILLS: '1' };

/** Command output a Worker gets inline; Claude Code saves the rest to a file it can read in parts (its default is 30,000). */
export const SHELL_OUTPUT_CHARS = 12_000;

/** Requests from one task that each start a Dispatcher turn; later ones wait for its next turn. */
export const MAX_REQUEST_WAKES = 5;

/** What the Dispatcher is told about a task that stopped for it: only a message to the Worker sets it going again. */
export const REPLY_NOTE = 'Its task stays open and keeps its Worker slot until the Worker hears from you: reply with send_to_worker, also after you did something else about it (create_task, request_decision).';

export type TellKind = 'answer' | 'request' | 'note';

/** Long text for the Dispatcher, cut where it would crowd its context; read_worker has the rest. */
export const clip = (text: string, max: number) => {
  const s = text.trim().replace(/\r?\n/g, '\n  ');
  return s.length > max ? `${s.slice(0, max)}… (cut; read_worker has the rest)` : s;
};

/**
 * How a shell call's description is written, so a permission card can say why and what comes of it (brief.ts
 * descParts, decision 318). Claude Code's shell tools only: Codex gives its own reason with an approval request.
 */
export const SHELL_DESC_RULE = '- In every shell tool call, write `description` in two parts, "<why you need this now> -> <what it changes when it runs>". Example: "e2e needs the Chromium build that is not installed -> downloads about 300 MB to the Playwright cache; no file in the repository changes". When the call needs approval, the user reads it on the approval card.';
/**
 * How a long check is waited for (T-0531): each look at a running suite's output, or a sleep between looks, is one
 * more step that reads the whole context again. Claude Code's shell tools only.
 */
export const WAIT_ONCE_RULE = '- Start a long run (a full test suite, e2e, a build) in the background and wait for the notice that it ended: do not read its output, poll or sleep before then. After a failure, rerun only what failed.';
export const QUESTION_TAG = '[Dispatcher question]';

export const question = (text: string) =>
  `${QUESTION_TAG} ${text}\n\nAnswer with the tell_dispatcher tool (kind "answer"), then go on with what you were doing. This is a question, not a new task.`;

export const planNudge = (task: Task) =>
  `[Plan needed] Your turn ended without a plan for ${task.id}. This task is plan-first, so it is not finished until the user approves a plan. Finish investigating and present your plan with ExitPlanMode now; if the user must decide something first, ask with AskUserQuestion. If you were told to hold, reply in one line and stop.`;

/** The task message may say to plan only or to wait for approval; this is that approval. */
export const planApproved = (task: Task) =>
  `[Plan approved] The user approved your plan for ${task.id}. That is the go-ahead this task was waiting for, even where the task message says to plan only: carry out the plan now in this session${task.kind === 'code' && task.branch ? ` on branch ${task.branch}` : ''}, and report the finished work as usual${task.kind === 'code' ? ', with the PR' : ''}. Do not stop at the plan.`;

/** The user approves from these lines; the full plan stays folded under them. */
export const planSummaryRule = () =>
  `Start the plan with these lines in ${langName()}, each one short phrase of at most ${BRIEF_MAX} characters, not a sentence: "WHAT: " what you will do, "HOW: " how you will do it, "RISK: " what could go wrong or is hard to undo, naming what it touches (a file, data, a behaviour users rely on), or "none" when nothing is, "OUTPUT: " what the user gets when it is done. The approval card shows them as they are; put the details below them.`;

/** The approval card lists the steps, their files and checks from these sections (shared/plan.ts planDoc). */
export const planFormatRule = () =>
  `Below the summary lines, write these sections with the headings and labels in English and the text in ${langName()}, short phrases rather than paragraphs: "## Steps", then for each step "### N. <step title>" with the lines "- Files: " the paths it changes (comma-separated), "- Change: " what changes, "- Why: " the reason, "- Test: " how it is checked, "- Size: " the lines you expect to add and remove, like "+120 -30"; then "## Verification" (the checks you will run), "## Out of scope" (what you will not do) and "## Open questions" (what the user should answer; "None" when there is nothing), each a list. Any other details go below them.`;

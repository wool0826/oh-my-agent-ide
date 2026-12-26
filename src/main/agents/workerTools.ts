// The app's own tools a Worker can call (recall from memory, propose a lesson, search past conversations, tell the Dispatcher), for Claude Code and for Codex.
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { type CodexTool } from './codexSession';
import { store } from '../store';
import { searchMemory } from '../memory';
import { memoryDirFor, searchClaudeMemory } from '../claudeContext';
import { paths } from '../paths';
import { HISTORY_MAX, type OwnTask } from '../../shared/historySearch';
import { HISTORY_TOOL, searchHistory } from '../history';
import { type Worker } from '../../shared/types';
import { TellKind } from './workerText';
import { noRead, type ReadFn } from './readFiles';
import { READ_FILES_TOOL, READ_ITEM_DESC, READ_MAX_CONTEXT, READ_MAX_ITEMS, READ_MAX_LINES } from '../../shared/multiRead';

/** A change to the task's planned steps: declare or revise them, or mark one done. Returns the tool's reply. */
export type StepsOp = { kind: 'set'; steps: unknown } | { kind: 'done'; step: unknown };
export type StepsFn = (op: StepsOp) => string;
/** The Worker's open task, whose own lines search_history leaves out. */
export type CurrentFn = () => OwnTask | null;
/** A lesson the Worker proposes for IDE memory (agents/memorySuggest.ts suggestFromWorker). Returns the tool's reply. */
export type SuggestFn = (text: string, reason: string) => string;

const SET_STEPS = 'Declare or revise the planned steps of your current task (3–7 short labels, in order, at most 12), so the user sees how far you are. A step already marked done stays done when the revised plan names it again, or rewords the step at the same position and keeps its words (for example "Run checks" -> "Run checks (unit, e2e)"). Revise a plan, don\'t replace it: while some steps are done and others are not, a plan that keeps none of the done ones is refused.';
const SUGGEST_MEMORY = "Propose one lasting lesson about this repository for the user's IDE memory, for later tasks of any Worker: a build, test, CI, tooling or convention rule you had to find out the hard way. The user sees it as a card and decides; nothing is saved unless they agree. One per task, so only when it matters. Never progress notes, what this task changed, one-off causes (a flaky run, a typo), or secrets.";
const SUGGEST_TEXT = 'One sentence that stands on its own as a rule, in the language of your reports.';
const SUGGEST_REASON = 'One sentence on how it helps later tasks.';
const noSuggest: SuggestFn = () => 'Not available.';

/** The bot builder's tools (main/botBuild.ts); they refuse on any task that is not a builder's. */
export interface BotTools {
  dryRun(a: { dir?: unknown; bot?: unknown }): Promise<string>;
  propose(a: { dir?: unknown; name?: unknown; repo?: unknown; job?: unknown; bot?: unknown }): string;
}
const BOT_DRY_RUN = 'Bot builder tasks only. Run a bot package folder (bot.json, its script, analyze.md) once, as its timer would, after the user allows it on a permission card: same runner, limits and environment, but no secret values (they are listed as missing; make the script handle that). Returns exit, timedOut, stdout, stderr, missing secrets, cli (required programs not on the PATH; an installed bot does not run without them), and (with bot, a bot\'s name) whether the output changed from that bot\'s last run and would be analyzed.';
const PROPOSE_BOT = 'Bot builder tasks only. Propose a bot package folder for the user\'s approval: a new bot (name, repo, job) or the next version of a bot (bot: its name). Returns at once; the answer comes later as a "[Bot approval]" message.';
const BOT_DIR = 'The package folder inside your working folder: relative to it, or absolute.';
const BOT_NAME = 'An existing bot\'s name: compare with its last run (bot_dry_run), or propose its next version (propose_bot).';
/** request_merge (T-0522, main/mergeRequest.ts). Returns the tool's reply. */
export type MergeFn = () => Promise<string>;
const noMerge: MergeFn = async () => 'Not available.';
const REQUEST_MERGE = "Ask the app to merge your finished work, when your task message says to merge. First commit, push and open the PR (in a local-only repository: commit on your branch), and run the tests and build. Your PR (or local branch) joins the app's merge queue, which merges one at a time after this turn: it takes the default branch in, runs the repository's checks (tests and build, or what the merge policy in your task message says), and squash-merges. A conflict or a failing test comes back to you as a message. Use it instead of gh pr merge, git merge or pushing to the default branch.";
const READ_ITEM_JSON = {
  type: 'object', additionalProperties: false, required: ['path'],
  properties: {
    path: { type: 'string', description: READ_ITEM_DESC.path },
    offset: { type: 'integer', minimum: 1, description: READ_ITEM_DESC.offset },
    limit: { type: 'integer', minimum: 1, maximum: READ_MAX_LINES, description: READ_ITEM_DESC.limit },
    pattern: { type: 'string', description: READ_ITEM_DESC.pattern },
    context: { type: 'integer', minimum: 0, maximum: READ_MAX_CONTEXT, description: READ_ITEM_DESC.context },
    ignore_case: { type: 'boolean', description: READ_ITEM_DESC.ignore_case },
  },
};
const READ_ITEM = z.object({
  path: z.string().describe(READ_ITEM_DESC.path),
  offset: z.number().int().min(1).optional().describe(READ_ITEM_DESC.offset),
  limit: z.number().int().min(1).max(READ_MAX_LINES).optional().describe(READ_ITEM_DESC.limit),
  pattern: z.string().optional().describe(READ_ITEM_DESC.pattern),
  context: z.number().int().min(0).max(READ_MAX_CONTEXT).optional().describe(READ_ITEM_DESC.context),
  ignore_case: z.boolean().optional().describe(READ_ITEM_DESC.ignore_case),
});
const STEP_DONE = 'Mark a step of your current task done (its 1-based number from set_steps) as soon as you finish it. The Dispatcher is told without being interrupted.';

/** Claude Code memory of the repository's main checkout; Workers without a repository share the IDE home's. */
export function workerMemoryDir(w: Worker) {
  const repo = w.repo ? store.repo(w.repo) : null;
  return memoryDirFor(repo ? repo.path : paths().home);
}

/**
 * A Worker's own tools: read-only memory search (IDE memory plus the shared Claude Code memory), a lesson proposal
 * (a card; only the user saves it), search of past conversations, its line to the Dispatcher and its planned steps.
 * None changes files, so all work in plan mode too.
 */

export function workerTools(memDir: string | null, tell: (kind: TellKind, text: string) => string, steps: StepsFn, current: CurrentFn = () => null, suggest: SuggestFn = noSuggest, bot: BotTools | null = null, merge: MergeFn = noMerge, read: ReadFn = noRead) {
  return createSdkMcpServer({
    name: 'oma',
    version: '0.6.2',
    alwaysLoad: true,
    tools: [
      tool(
        'tell_dispatcher',
        'Say something to the Dispatcher without ending your turn. kind "answer": the answer to a "[Dispatcher question]". kind "request": something you need the Dispatcher to do or answer (what another Worker is doing, a new task for work outside yours); its reply comes later as a "[Dispatcher]" message. kind "note": news that needs no reply.',
        {
          kind: z.enum(['answer', 'request', 'note']),
          text: z.string().describe('Complete on its own: the Dispatcher does not see your conversation.'),
        },
        async (a) => ({ content: [{ type: 'text' as const, text: tell(a.kind, a.text) }] }),
        { annotations: { readOnlyHint: true } },
      ),
      tool('set_steps', SET_STEPS, { steps: z.array(z.string()).describe('Short step labels, for example "Write tests"') },
        async (a) => ({ content: [{ type: 'text' as const, text: steps({ kind: 'set', steps: a.steps }) }] }), { annotations: { readOnlyHint: true } }),
      tool('request_merge', REQUEST_MERGE, {}, async () => ({ content: [{ type: 'text' as const, text: await merge() }] })),
      tool('step_done', STEP_DONE, { step: z.number().int().describe('Step number, 1-based') },
        async (a) => ({ content: [{ type: 'text' as const, text: steps({ kind: 'done', step: a.step }) }] }), { annotations: { readOnlyHint: true } }),
      tool('recall', "Search the user's memory: preferences, repository notes, past decisions and finished tasks (IDE memory), and the Claude Code memory shared for this repository.", { query: z.string() }, async (a) => {
        const ide = searchMemory(a.query, 8).map((h) => `[ide] ${h.path}:${h.line} ${h.text}`);
        const cc = memDir ? searchClaudeMemory(a.query, [memDir], 8).map((h) => `[claude] ${h.file}:${h.line} ${h.text}`) : [];
        const lines = [...ide, ...cc];
        return { content: [{ type: 'text' as const, text: lines.length ? lines.join('\n') : 'Nothing relevant in memory.' }] };
      }),
      tool('suggest_memory', SUGGEST_MEMORY, { text: z.string().describe(SUGGEST_TEXT), reason: z.string().describe(SUGGEST_REASON) },
        async (a) => ({ content: [{ type: 'text' as const, text: suggest(a.text, a.reason) }] }), { annotations: { readOnlyHint: true } }),
      tool('search_history', HISTORY_TOOL, { query: z.string(), limit: z.number().int().min(1).max(HISTORY_MAX).optional() },
        async (a) => ({ content: [{ type: 'text' as const, text: await searchHistory(a.query, a.limit, current()) }] }), { annotations: { readOnlyHint: true } }),
      tool('read_files', READ_FILES_TOOL, { reads: z.array(READ_ITEM).min(1).max(READ_MAX_ITEMS) },
        async (a) => ({ content: [{ type: 'text' as const, text: await read(a) }] }), { annotations: { readOnlyHint: true } }),
      ...(bot ? [
        tool('bot_dry_run', BOT_DRY_RUN, { dir: z.string().describe(BOT_DIR), bot: z.string().optional().describe(BOT_NAME) },
          async (a) => ({ content: [{ type: 'text' as const, text: await bot.dryRun(a) }] })),
        tool('propose_bot', PROPOSE_BOT, {
          dir: z.string().describe(BOT_DIR),
          name: z.string().optional().describe('A new bot\'s name: lower-case letters, digits and "-".'),
          repo: z.string().optional().describe('A new bot\'s registered repository.'),
          job: z.string().optional().describe('A new bot\'s job in a sentence or two, in the user\'s words.'),
          bot: z.string().optional().describe(BOT_NAME),
        }, async (a) => ({ content: [{ type: 'text' as const, text: bot.propose(a) }] })),
      ] : []),
    ],
  });
}

/** What the recall tool answers: IDE memory, plus the Claude Code memory shared for the repository. */
export function recallText(memDir: string | null, query: string) {
  const ide = searchMemory(query, 8).map((h) => `[ide] ${h.path}:${h.line} ${h.text}`);
  const cc = memDir ? searchClaudeMemory(query, [memDir], 8).map((h) => `[claude] ${h.file}:${h.line} ${h.text}`) : [];
  const lines = [...ide, ...cc];
  return lines.length ? lines.join('\n') : 'Nothing relevant in memory.';
}

/** The same tools for a Worker that runs on Codex. */
export function workerCodexTools(memDir: string | null, tell: (kind: TellKind, text: string) => string, steps: StepsFn, current: CurrentFn = () => null, suggest: SuggestFn = noSuggest, bot: BotTools | null = null, merge: MergeFn = noMerge, read: ReadFn = noRead): CodexTool[] {
  return [
    {
      name: 'tell_dispatcher',
      description: 'Say something to the Dispatcher without ending your turn. kind "answer": the answer to a "[Dispatcher question]". kind "request": something you need the Dispatcher to do or answer; its reply comes later as a "[Dispatcher]" message. kind "note": a milestone that needs no reply.',
      inputSchema: {
        type: 'object', additionalProperties: false, required: ['kind', 'text'],
        properties: { kind: { type: 'string', enum: ['answer', 'request', 'note'] }, text: { type: 'string', description: 'Complete on its own: the Dispatcher does not see your conversation.' } },
      },
      run: (a) => {
        const kind = (['answer', 'request', 'note'] as const).find((k) => k === a?.kind);
        if (!kind || typeof a?.text !== 'string' || !a.text.trim()) throw new Error('tell_dispatcher needs kind (answer, request or note) and text.');
        return tell(kind, a.text);
      },
    },
    {
      name: 'set_steps',
      description: SET_STEPS,
      inputSchema: { type: 'object', additionalProperties: false, required: ['steps'], properties: { steps: { type: 'array', items: { type: 'string' } } } },
      run: (a) => steps({ kind: 'set', steps: a?.steps }),
    },
    {
      name: 'step_done',
      description: STEP_DONE,
      inputSchema: { type: 'object', additionalProperties: false, required: ['step'], properties: { step: { type: 'integer' } } },
      run: (a) => steps({ kind: 'done', step: a?.step }),
    },
    {
      name: 'request_merge',
      description: REQUEST_MERGE,
      inputSchema: { type: 'object', additionalProperties: false, properties: {} },
      run: () => merge(),
    },
    {
      name: 'recall',
      description: "Search the user's memory: preferences, repository notes, past decisions and finished tasks.",
      inputSchema: { type: 'object', additionalProperties: false, required: ['query'], properties: { query: { type: 'string' } } },
      run: (a) => recallText(memDir, String(a?.query ?? '')),
    },
    {
      name: 'suggest_memory',
      description: SUGGEST_MEMORY,
      inputSchema: {
        type: 'object', additionalProperties: false, required: ['text', 'reason'],
        properties: { text: { type: 'string', description: SUGGEST_TEXT }, reason: { type: 'string', description: SUGGEST_REASON } },
      },
      run: (a) => {
        if (typeof a?.text !== 'string' || !a.text.trim()) throw new Error('suggest_memory needs text.');
        return suggest(a.text, typeof a?.reason === 'string' ? a.reason : '');
      },
    },
    {
      name: 'search_history',
      description: HISTORY_TOOL,
      inputSchema: {
        type: 'object', additionalProperties: false, required: ['query'],
        properties: { query: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: HISTORY_MAX } },
      },
      run: (a) => searchHistory(String(a?.query ?? ''), a?.limit, current()),
    },
    {
      name: 'read_files',
      description: READ_FILES_TOOL,
      inputSchema: {
        type: 'object', additionalProperties: false, required: ['reads'],
        properties: { reads: { type: 'array', minItems: 1, maxItems: READ_MAX_ITEMS, items: READ_ITEM_JSON } },
      },
      run: (a) => read(a),
    },
    ...(bot ? [
      {
        name: 'bot_dry_run',
        description: BOT_DRY_RUN,
        inputSchema: { type: 'object', additionalProperties: false, required: ['dir'], properties: { dir: { type: 'string', description: BOT_DIR }, bot: { type: 'string', description: BOT_NAME } } },
        run: (a: Record<string, unknown> | undefined) => bot.dryRun({ dir: a?.dir, bot: a?.bot }),
      },
      {
        name: 'propose_bot',
        description: PROPOSE_BOT,
        inputSchema: {
          type: 'object', additionalProperties: false, required: ['dir'],
          properties: { dir: { type: 'string', description: BOT_DIR }, name: { type: 'string' }, repo: { type: 'string' }, job: { type: 'string' }, bot: { type: 'string', description: BOT_NAME } },
        },
        run: (a: Record<string, unknown> | undefined) => bot.propose({ dir: a?.dir, name: a?.name, repo: a?.repo, job: a?.job, bot: a?.bot }),
      },
    ] : []),
  ];
}

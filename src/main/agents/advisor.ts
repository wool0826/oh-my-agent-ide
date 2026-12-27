import { fakeMode } from '../fake';
import { loadSettings } from '../settings';
import { helperQuery, type HelperAsk } from '../helperQuery';
import { helperMemoryDigest, searchMemory } from '../memory';
import { memoryDirFor, searchClaudeMemory, userRules } from '../claudeContext';
import { store } from '../store';
import { paths } from '../paths';
import { langName } from '../i18n';
import { RISKY_ACTIONS } from '../../shared/awayMode';
import { HELPER_TIMEOUT_MS } from '../../shared/timeLimit';

export interface AdvisorVerdict { canAnswer: boolean; answer: string; basis: string }

/**
 * Decide whether the Dispatcher can answer a Worker's question on the user's behalf.
 * Answer only with clear support in memory; otherwise it goes to the decision inbox.
 * Null without an answer: at once when `signal` aborts (the Worker was stopped), and after `limitMs` at the latest.
 */
export async function adviseOnQuestion(input: { workerId: string; taskTitle: string; question: string; options: string[] }, signal?: AbortSignal, ask?: HelperAsk, limitMs = HELPER_TIMEOUT_MS): Promise<AdvisorVerdict | null> {
  if (fakeMode()) return null; // no model to ask: the question goes to the user
  const about = `${input.question} ${input.options.join(' ')} ${input.taskTitle}`;
  const w = store.worker(input.workerId);
  const repo = w?.repo ? store.repo(w.repo) : null;
  const digest = helperMemoryDigest(repo?.name ?? null, about);
  // The digest has the matching topic entries: only what it lacks (decisions, tasks, cut entries) is listed again.
  const hits = searchMemory(about, 10).filter((h) => !digest.includes(h.text.replace(/^(?:[-*]|\d+\.) /, '')))
    .map((h) => `- (${h.path}:${h.line}) ${h.text}`).join('\n');
  const ccHits = !loadSettings().claudeMemory ? '' : searchClaudeMemory(`${input.question} ${input.options.join(' ')}`, [memoryDirFor(repo ? repo.path : paths().home)], 6)
    .map((h) => `- (${h.file}:${h.line}) ${h.text}`).join('\n');
  const rules = loadSettings().claudeRules ? userRules(undefined, 6000) : '';
  const prompt = [
    `While working on "${input.taskTitle}", Worker ${input.workerId} asked the user this question.`,
    `Question: ${input.question}`,
    input.options.length ? `Options: ${input.options.map((o) => `"${o}"`).join(', ')}` : '',
    '',
    "The user's memory (preferences, repo notes, past decisions):",
    digest || '(empty)',
    '',
    'Memory lines that look related to the question:',
    hits || '(none)',
    ccHits ? `\nRelated lines from the Claude Code memory for this repository:\n${ccHits}` : '',
    rules ? `\nThe user's own rules for Claude:\n${rules}` : '',
    '',
    'Set canAnswer=true only if memory or the user\'s rules clearly support an answer (a preference, rule or past decision on the same topic).',
    `If it needs guessing, or it is risky or hard to undo (${RISKY_ACTIONS}), set canAnswer=false, whatever memory says: a past answer on such a question is no basis.`,
    `If there are options, answer with an option's exact wording. basis is one sentence, in ${langName()}, quoting the memory it relies on.`,
    `When canAnswer is false, basis is one short sentence, in ${langName()}, on why the user must decide, naming the choice itself (which file, name, behaviour or cost): what memory lacks on it, or what it risks. Never a general phrase such as "needs the user's input". The user sees it on the question card.`,
  ].filter(Boolean).join('\n');

  const out = await helperQuery({
    name: 'advisor', prompt, limitMs, signal, ask,
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['canAnswer', 'answer', 'basis'],
      properties: { canAnswer: { type: 'boolean' }, answer: { type: 'string' }, basis: { type: 'string' } },
    },
  }) as { canAnswer?: unknown; answer?: unknown; basis?: unknown } | null;
  if (typeof out?.canAnswer !== 'boolean') return null;
  return { canAnswer: out.canAnswer && !!out.answer, answer: String(out.answer ?? ''), basis: String(out.basis ?? '') };
}

// The Dispatcher's board tools for IDE memory and past conversations (split from dispatcher.ts, T-0523).
import { tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { store } from '../../store';
import { bots } from '../../bots';
import { findBot } from '../../../shared/bots';
import { forgetEntry, saveEntry, searchMemory } from '../../memory';
import { forgotReply, savedReply } from '../../../shared/memoryEdit';
import { HISTORY_TOOL, searchHistory } from '../../history';
import { HISTORY_MAX } from '../../../shared/historySearch';
import { memoryDirFor, searchClaudeMemory } from '../../claudeContext';
import { paths } from '../../paths';
import { loadSettings } from '../../settings';
import { ok, fail } from '../dispatcher';
import type { Dispatcher } from '../dispatcher';

export function memoryTools(_d: Dispatcher) {
  return [
    tool('remember', "Save the user's lasting preferences, principles, repository traits, or important decisions to IDE memory. These become the basis for answering on the user's behalf. To change a saved entry, pass it in replaces; never add a second entry that repeats or contradicts one.", {
      scope: z.enum(['preference', 'repo', 'decision', 'note', 'bot']),
      text: z.string(),
      repo: z.string().optional(),
      bot: z.string().optional().describe('With scope bot: the bot\'s name. What the bot learned goes to its own memory file.'),
      replaces: z.string().optional().describe('A saved entry this one replaces, quoted from the memory digest or recall (not for scope decision). It is taken out.'),
    }, async (a) => {
      const b = a.scope === 'bot' ? findBot(a.bot, bots.list()) : null;
      if (a.scope === 'bot' && !b) return fail('No such bot.');
      const r = savedReply(saveEntry(a.scope, a.text, b ? b.name : a.repo, { replaces: a.replaces }));
      return r.ok ? ok(r.text) : fail(r.text);
    }),
    tool('forget', 'Take one saved entry out of IDE memory: a rule the user withdrew, an instruction whose time has passed, or a wrong or repeated entry. Do not save a note that it was withdrawn.', {
      scope: z.enum(['preference', 'repo', 'note', 'bot']),
      text: z.string().describe('The entry, quoted from the memory digest or recall.'),
      repo: z.string().optional(),
      bot: z.string().optional().describe('With scope bot: the bot\'s name.'),
    }, async (a) => {
      const b = a.scope === 'bot' ? findBot(a.bot, bots.list()) : null;
      if (a.scope === 'bot' && !b) return fail('No such bot.');
      const r = forgotReply(forgetEntry(a.scope, a.text, b ? b.name : a.repo));
      return r.ok ? ok(r.text) : fail(r.text);
    }),
    tool('recall', 'Search IDE memory and the Claude Code memory kept for registered repositories.', { query: z.string() }, async (a) => {
      const ide = searchMemory(a.query, 10).map((h) => `[ide] ${h.path}:${h.line} ${h.text}`);
      const dirs = loadSettings().claudeMemory ? [memoryDirFor(paths().home), ...store.data.repos.map((r) => memoryDirFor(r.path))] : [];
      const cc = searchClaudeMemory(a.query, dirs, 8).map((h) => `[claude] ${h.file}:${h.line} ${h.text}`);
      const lines = [...ide, ...cc];
      return ok(lines.length ? lines.join('\n') : 'Nothing relevant in memory.');
    }),
    tool('search_history', HISTORY_TOOL, { query: z.string(), limit: z.number().int().min(1).max(HISTORY_MAX).optional() },
      async (a) => ok(await searchHistory(a.query, a.limit))),
  ];
}

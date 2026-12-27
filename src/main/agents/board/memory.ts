// The Dispatcher's board tools for IDE memory and past conversations (split from dispatcher.ts, T-0523).
import { tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { store } from '../../store';
import { bots } from '../../bots';
import { findBot } from '../../../shared/bots';
import { forgetEntry, saveEntry } from '../../memory';
import { RECALL_SHAPE, recall, recallAbout } from '../recall';
import { forgotReply, savedReply } from '../../../shared/memoryEdit';
import { HISTORY_TOOL, searchHistory } from '../../history';
import { HISTORY_MAX } from '../../../shared/historySearch';
import { memoryDirFor } from '../../claudeContext';
import { paths } from '../../paths';
import { loadSettings } from '../../settings';
import { ok, fail } from './reply';
import type { Dispatcher } from '../dispatcher';

export function memoryTools(d: Dispatcher) {
  return [
    tool('remember', "Save the user's lasting preferences, principles, repository traits, or important decisions to IDE memory. These become the basis for answering on the user's behalf. To change a saved entry, pass it in replaces; never add a second entry that repeats or contradicts one. A preference or repository entry goes to the always-read core file or to a topic file the memory index names: say which with always or topic when you know, else the app picks.", {
      scope: z.enum(['preference', 'repo', 'decision', 'note', 'bot']),
      text: z.string(),
      repo: z.string().optional(),
      bot: z.string().optional().describe('With scope bot: the bot\'s name. What the bot learned goes to its own memory file.'),
      replaces: z.string().optional().describe('A saved entry this one replaces, quoted from the memory digest or recall (not for scope decision). It is taken out.'),
      topic: z.string().optional().describe('With scope preference or repo: the topic file for it, by its name in the index ("ui" for preferences/ui.md). A new name makes a new file: only when no topic there fits, and with about.'),
      about: z.string().optional().describe('With a new topic: its line in the index, what the file holds and when to read it. Example: "Release steps and versions. Read before a release."'),
      always: z.boolean().optional().describe('With scope preference or repo: true for a rule that must hold on every turn or task, such as what only the user may decide. The core file is small: everything else goes to a topic.'),
    }, async (a) => {
      const b = a.scope === 'bot' ? findBot(a.bot, bots.list()) : null;
      if (a.scope === 'bot' && !b) return fail('No such bot.');
      const r = savedReply(d.ownMemory(() => saveEntry(a.scope, a.text, b ? b.name : a.repo, { replaces: a.replaces, topic: a.topic, about: a.about, always: a.always })));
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
      const r = forgotReply(d.ownMemory(() => forgetEntry(a.scope, a.text, b ? b.name : a.repo)));
      return r.ok ? ok(r.text) : fail(r.text);
    }),
    tool('recall', recallAbout('IDE memory and the Claude Code memory kept for registered repositories.'), RECALL_SHAPE, async (a) => {
      const dirs = loadSettings().claudeMemory ? [memoryDirFor(paths().home), ...store.data.repos.map((r) => memoryDirFor(r.path))] : [];
      return ok(recall(a, dirs, 10));
    }),
    tool('search_history', HISTORY_TOOL, { query: z.string(), limit: z.number().int().min(1).max(HISTORY_MAX).optional() },
      async (a) => ok(await searchHistory(a.query, a.limit))),
  ];
}

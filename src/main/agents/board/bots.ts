// The Dispatcher's board tool for bots (T-0881). What a bot is made of still goes through the builder's proposal card.
import { tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { automations } from '../../automations';
import { buildBot } from '../../botBuild';
import { bots } from '../../bots';
import { botAutos, findBot } from '../../../shared/bots';
import { store } from '../../store';
import { ok, fail } from './reply';
import { attempt, needsWord, noRepo, userSaid } from './word';
import type { Dispatcher } from '../dispatcher';

export function botsTools(d: Dispatcher) {
  return [
    tool('bots', 'The user\'s bots: list them, pause or resume one, run one now, or build: a Worker makes a new bot or changes one as asked, and the user approves what it proposes on a card. Only when the user asks. Removing a bot, its secrets and its tools stay with the user, in the Bots view.', {
      action: z.enum(['list', 'pause', 'resume', 'run', 'build']),
      bot: z.string().optional().describe('Its name. With build: the bot to change; left out, a new one.'),
      request: z.string().optional().describe('With build: what the bot should do or what to change, complete on its own.'),
      repo: z.string().optional().describe('With build of a new bot: its repository.'),
      user_said: userSaid,
    }, async (a) => {
      const list = bots.list();
      if (a.action === 'list') {
        return ok(list.map((b) => `- ${b.name} (${b.repo})${b.paused ? ', paused' : ''}: ${b.job.replace(/\s+/g, ' ').slice(0, 200)} Triggers: ${botAutos(b, automations.list()).map((x) => x.title).join('; ') || 'none'}${b.watch ? '; a script watch' : ''}.`).join('\n') || 'No bots.');
      }
      const no = needsWord(d, a.user_said, `a bot's ${a.action}`);
      if (no) return fail(no);
      const b = findBot(a.bot, list);
      if (!b && (a.bot || a.action !== 'build')) return fail(`No bot ${a.bot ?? ''}. The bots: ${list.map((x) => x.name).join(', ') || 'none'}.`);
      return attempt(async () => {
        if (a.action === 'build') {
          if (!a.request?.trim()) throw new Error('Say in request what the bot should do.');
          if (!b && !store.repo(a.repo ?? '')) throw new Error(noRepo(a.repo ?? ''));
          const r = await buildBot(a.request, b?.repo ?? a.repo!, b?.id ?? null);
          d.acted();
          return `${r.id}${r.worker ? ` on ${r.worker}` : ''} builds it. Its proposal comes to the user as a card; nothing is installed before they approve it.`;
        }
        if (a.action === 'run') {
          bots.runNamed(b!.name, d.remoteTurn);
          return `${b!.name} runs now.`;
        }
        const was = b!.paused;
        bots.setPaused(b!.id, a.action === 'pause');
        return `${b!.name}: ${was ? 'paused' : 'on'} → ${b!.paused ? 'paused' : 'on'}.`;
      });
    }),
  ];
}

import { handle } from './handle';
import { bots, type BotInput } from '../bots';
import { pollAutomationEvents } from '../prmonitor';
import { botWatch } from '../botWatch';
import { botRunLaunch } from '../botCli';
import { buildBot, proposalDir, trialProposal } from '../botBuild';
import { botMemoryText } from '../memory';
import { applyTidy, proposeTidy, setNightly } from '../memoryTidy';

/** Bots (T-0317): made, changed, paused and removed from the Bots view; their triggers are automations. */
export function registerBotIpc() {
  // A new or changed bot's event triggers take note of what is on GitHub now, as a new automation does.
  handle('bot:add', (input: BotInput) => { const b = bots.add(input); void pollAutomationEvents(); return b; });
  handle('bot:update', (id: string, input: BotInput) => { const b = bots.update(id, input); void pollAutomationEvents(); return b; });
  handle('bot:pause', (id: string, paused: boolean) => { bots.setPaused(id, paused === true); });
  handle('bot:run', (id: string) => { bots.runNow(id); });
  // Ask <bot> under its home (T-0347): its chat message's id; and how the command line runs a bot.
  handle('bot:ask', (id: string, text: string) => bots.ask(String(id), String(text ?? '')));
  handle('bot:cli', () => botRunLaunch());
  // A trigger's run again, from the Runs tab of a bot with triggers only (T-0343).
  handle('bot:rerun', (id: string, autoId: string) => { bots.rerun(String(id), String(autoId)); });
  handle('bot:remove', (id: string) => { bots.remove(id); });
  // A bot's script watch (T-0312): its runs, newest first, and which secrets have a value; a secret set or dropped.
  handle('bot:runs', (id: string, limit?: number) => botWatch.runs(String(id), Number(limit) || 50));
  handle('bot:secrets', (id: string) => botWatch.secretNames(String(id)));
  // The Tools tab (T-0343): the programs the version in use requires, found on the PATH or not.
  handle('bot:clis', (id: string) => botWatch.clis(String(id)));
  // Its MCP servers (T-0344): list them again (one, or all), and one tool's switch.
  handle('bot:mcp', (id: string, server?: string | null) => botWatch.refreshMcp(String(id), typeof server === 'string' ? server : undefined));
  handle('bot:mcpTool', (id: string, server: string, tool: string, on: boolean) => { botWatch.setTool(String(id), String(server), String(tool), on === true); });
  handle('bot:secret', (id: string, name: string, value: string | null) => { botWatch.setSecret(String(id), String(name), typeof value === 'string' ? value : null); });
  // The bot builder (T-0315): a builder task from the window, and a proposal card's dry run and files.
  handle('bot:build', (request: string, repo: string, botId?: string | null) => buildBot(String(request ?? ''), String(repo ?? ''), typeof botId === 'string' ? botId : null));
  handle('bot:proposalTrial', (id: string) => trialProposal(String(id)));
  handle('bot:proposalDir', (id: string) => proposalDir(String(id)));
  // Bot Home's Runs and Script tabs (T-0315): a run's output, the version in use and the kept ones, a rollback, a dry run, a folder.
  handle('bot:runOutput', (id: string, at: string) => botWatch.runOutput(String(id), String(at)));
  handle('bot:script', (id: string) => botWatch.script(String(id)));
  handle('bot:version', (id: string, v: number) => botWatch.versionFiles(String(id), Number(v)));
  handle('bot:rollback', (id: string, v: number) => { botWatch.rollback(String(id), Number(v)); });
  handle('bot:trial', (id: string) => botWatch.trialApproved(String(id)));
  handle('bot:folder', (id: string, which: string) => botWatch.folder(String(id), which === 'out' ? 'out' : 'files'));
  // The Memory tab (T-0346): the file, a tidy proposed and applied, the nightly switch.
  handle('bot:memory', (id: string) => { const b = bots.get(String(id)); return b ? botMemoryText(b.name) : ''; });
  handle('bot:memTidy', (id: string) => proposeTidy(String(id)));
  handle('bot:memApply', (id: string, before: string, text: string) => { applyTidy(String(id), String(before ?? ''), String(text ?? '')); });
  handle('bot:memNightly', (id: string, on: boolean) => { setNightly(String(id), on === true); });
}

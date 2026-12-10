import { handle } from './handle';
import { bots, type BotInput } from '../bots';
import { pollAutomationEvents } from '../prmonitor';
import { botWatch } from '../botWatch';

/** Bots (T-0317): made, changed, paused and removed from the Bots view; their triggers are automations. */
export function registerBotIpc() {
  // A new or changed bot's event triggers take note of what is on GitHub now, as a new automation does.
  handle('bot:add', (input: BotInput) => { const b = bots.add(input); void pollAutomationEvents(); return b; });
  handle('bot:update', (id: string, input: BotInput) => { const b = bots.update(id, input); void pollAutomationEvents(); return b; });
  handle('bot:pause', (id: string, paused: boolean) => { bots.setPaused(id, paused === true); });
  handle('bot:run', (id: string) => { bots.runNow(id); });
  handle('bot:remove', (id: string) => { bots.remove(id); });
  // A bot's script watch (T-0312): its runs, newest first, and which secrets have a value; a secret set or dropped.
  handle('bot:runs', (id: string, limit?: number) => botWatch.runs(String(id), Number(limit) || 50));
  handle('bot:secrets', (id: string) => botWatch.secretNames(String(id)));
  handle('bot:secret', (id: string, name: string, value: string | null) => { botWatch.setSecret(String(id), String(name), typeof value === 'string' ? value : null); });
}

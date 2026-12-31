// The Dispatcher's tools as one list, in BOARD_ORDER, and the MCP server a Claude session gets them from
// (split from dispatcher.ts, T-0588).

import { createSdkMcpServer } from '@anthropic-ai/claude-agent-sdk';
import { reposTools } from './repos';
import { workersTools } from './workers';
import { tasksTools } from './tasks';
import { queueTools } from './queue';
import { decisionsTools } from './decisions';
import { memoryTools } from './memory';
import { appTools } from './app';
import { loopsTools } from './loops';
import { repliesTools } from './replies';
import { botsTools } from './bots';
import { BOARD_ORDER } from './order';
import type { Dispatcher } from '../dispatcher';

export function boardServer(d: Dispatcher) {
  return createSdkMcpServer({
    // 'ide' is reserved by Claude Code for IDE integration and its tools get filtered out.
    name: 'board',
    version: '0.6.2',
    // Always visible (not deferred behind tool search). Cloning can take long, so the timeout is generous.
    alwaysLoad: true,
    timeout: 45 * 60_000,
    tools: boardTools(d),
  });
}

/** The Dispatcher's tools, the same list whether it runs on Claude Code (an MCP server) or on Codex (dynamic tools).
 * Each group is a module beside this one; they are listed in BOARD_ORDER (T-0523). */
export function boardTools(d: Dispatcher) {
  const all = [...reposTools(d), ...workersTools(d), ...tasksTools(d), ...queueTools(d), ...decisionsTools(d), ...memoryTools(d), ...appTools(d), ...loopsTools(d), ...repliesTools(d), ...botsTools(d)];
  const at = (n: string) => { const i = BOARD_ORDER.indexOf(n); return i < 0 ? BOARD_ORDER.length : i; };
  return all.sort((a, b) => at(a.name) - at(b.name));
}

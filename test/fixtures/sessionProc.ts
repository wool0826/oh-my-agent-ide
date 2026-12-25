// Stands in for the Claude Code processes of AgentSession: each start gives a process the test speaks for and ends by
// hand. No Claude Code process is started.
import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { accounts } from '../../src/main/accounts';
import { AgentSession } from '../../src/main/agents/session';

export interface Proc {
  account: string | null;
  /** What the session sent it. */
  got: string[];
  /** What the session asked of it besides messages, in order: 'interrupt', 'close', 'background <tool use id>', 'stop <task id>'. */
  asked: string[];
  /** Its answer to backgroundTasks: whether the call moved, or an error to throw. */
  background: boolean | Error;
  /** Says something as Claude Code does. */
  say(m: Record<string, unknown>): void;
  /** Ends with an error, as a killed process does. */
  die(message: string): void;
  /** Ends with no error. */
  end(): void;
}

export const procs: Proc[] = [];
export const lastProc = () => procs[procs.length - 1];

/** From now on every AgentSession starts one of these. */
export function fakeProcesses() {
  AgentSession.prototype.start = function (this: AgentSession, keepTools = false) {
    const s = this as unknown as { pickArtifacts(keep: boolean): void; consume(q: unknown): Promise<void> };
    s.pickArtifacts(keepTools);
    const said: Record<string, unknown>[] = [];
    let over = false;
    let error: Error | null = null;
    let wake = () => {};
    const p: Proc = {
      account: accounts.get(this.cfg.accountId)?.id ?? null, got: [], asked: [], background: true,
      say(m) { said.push(m); wake(); },
      die(message) { error = new Error(message); wake(); },
      end() { over = true; wake(); },
    };
    procs.push(p);
    const q = {
      async *[Symbol.asyncIterator]() {
        for (;;) {
          if (said.length) yield said.shift();
          else if (error) throw error;
          else if (over) return;
          else await new Promise<void>((r) => { wake = r; });
        }
      },
      close() { p.asked.push('close'); p.end(); },
      async interrupt() { p.asked.push('interrupt'); },
      async backgroundTasks(id: string) { p.asked.push(`background ${id}`); if (p.background instanceof Error) throw p.background; return p.background; },
      async stopTask(id: string) { p.asked.push(`stop ${id}`); },
      async mcpServerStatus() { return []; },
      async setModel() {},
      async setPermissionMode() {},
    };
    Object.assign(this, { q, input: { push: (m: SDKUserMessage) => { p.got.push(String(m.message.content)); }, close() {} }, background: 0, shells: 0, interrupted: false, limitHit: false });
    this.ev.onAccount?.(this.cfg.accountId);
    void s.consume(q);
  };
}

export const said = {
  init: (id: string) => ({ type: 'system', subtype: 'init', session_id: id }),
  text: (text: string, tokens = 20_000) => ({ type: 'assistant', parent_tool_use_id: null, message: { model: 'claude-opus-5-5', content: [{ type: 'text', text }], usage: { input_tokens: tokens, output_tokens: 0 } } }),
  tool: (id: string, name: string, input: Record<string, unknown>) => ({ type: 'assistant', parent_tool_use_id: null, message: { model: 'claude-opus-5-5', content: [{ type: 'tool_use', id, name, input }], usage: { input_tokens: 20_000, output_tokens: 0 } } }),
  toolResult: (id: string) => ({ type: 'user', parent_tool_use_id: null, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } }),
  compacted: { type: 'system', subtype: 'compact_boundary', compact_metadata: { trigger: 'manual', pre_tokens: 190_000, post_tokens: 9_000 } },
  result: (text = '', over: Record<string, unknown> = {}) => ({ type: 'result', subtype: 'success', is_error: false, result: text, ...over }),
};

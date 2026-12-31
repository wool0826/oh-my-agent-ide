// The script language of the fake agent (decision 127): lines of "@fake <step> <text>" in a message tell the
// stand-in session what to do in that turn, so every flow of the app can be run without an account or usage.

export type FakeStep =
  /** Says the text as written; from a `lines` step, a written "\n" in it is a line break. */
  | { do: 'say'; text: string }
  /** Says the lines of the message it received that contain `match` (what an agent was told, for a test to read). */
  | { do: 'echo'; match: string }
  | { do: 'tool'; name: string; summary: string }
  /**
   * Asks for a shell command through the real permission path; `pspermission` asks for it as PowerShell.
   * Text after " ## " is the call's `description`, as Claude Code writes it.
   */
  | { do: 'permission'; command: string; tool?: 'PowerShell'; description?: string }
  /** Asks the user a question with options through the real question path. */
  /**
   * A question. For the Dispatcher it is a request_decision card: "!" before the question is needs_user, and "*" before
   * an option makes it the recommended one. Text after " ## " in an option is its description; for the Dispatcher, a
   * ref of that option (T-0366).
   */
  | { do: 'ask'; question: string; options: string[]; recommended?: string; needsUser?: boolean; descriptions?: string[]; deadline?: number }
  /** A card with several questions (T-0500): `asks Title || L3 Gap | *A | B || L4 Text | A | B`. */
  | { do: 'asks'; question: string; questions: { key: string; question: string; options: string[]; recommended?: string }[] }
  /** The Dispatcher's update_decision on its last open card: `recard New question? | A | B` (T-0682). */
  | { do: 'recard'; question: string; options: string[] }
  /** The Dispatcher's reply buttons (T-0871): `suggest Done | Later ## Not now, tomorrow`; the text after " ## " is what is sent. */
  | { do: 'suggest'; replies: { label: string; text?: string }[] }
  /** Its close_replies on the last message with open buttons: `settle answered`, or `settle moot`. */
  | { do: 'settle'; answered: boolean }
  /** Submits a plan for approval. */
  | { do: 'plan'; plan: string }
  /** Writes a file in the working folder. */
  | { do: 'write'; file: string; content: string }
  /** Commits everything in the working folder. */
  | { do: 'commit'; message: string }
  | { do: 'wait'; ms: number }
  /** Waits until a file is there: a test makes it once it has seen what it had to see before the script goes on (T-0740). */
  | { do: 'until'; file: string }
  | { do: 'tokens'; n: number }
  /** Worker only: Claude Code compacts the conversation by itself in the middle of the turn (the task's record goes back after it). */
  | { do: 'compact' }
  /** The turn ends without a report, as one that waits for background work does: the task stays open. */
  | { do: 'silent' }
  /** Worker only: declares its plan (set_steps), labels split by "|". */
  | { do: 'steps'; steps: string[] }
  /** Worker only: marks step n done (step_done). */
  | { do: 'step'; n: number }
  /** Dispatcher only: creates a task. `prompt` is the Worker's own script. */
  | { do: 'task'; repo: string | null; title: string; prompt: string; skills?: string[]; account?: string; hold?: boolean; permission?: string; scope?: { target: string; change: string; keep: string }; topic?: string }
  /** Lines of the turn's last message: what a real Worker reports with. */
  | { do: 'result'; text: string }
  | { do: 'pr'; url: string }
  | { do: 'file'; path: string }
  | { do: 'link'; url: string }
  /** A line of the explanation under the report's protocol lines, after a blank line. */
  | { do: 'body'; text: string }
  | { do: 'blocked'; why: string }
  /** A bot builder's tool (bot_dry_run, propose_bot) called with its JSON arguments; the turn says its answer. */
  | { do: 'bot'; tool: 'dry-run' | 'propose'; args: Record<string, unknown> }
  /** Worker only: says the bot MCP servers its session has now (T-0344), by session name. */
  | { do: 'servers' }
  /** Calls a tool by its full name (mcp__<server>__<tool>) through the real permission path. */
  | { do: 'mcp'; tool: string }
  /** Dispatcher only: sleep_when_done with on (`@fake sleep on`) or off; the turn says its answer. */
  | { do: 'sleep'; on: boolean }
  /** Dispatcher only: one of its board tools called with JSON arguments (`@fake board repo_settings {…}`); the turn says its answer. */
  | { do: 'board'; tool: string; args: Record<string, unknown> }
  /** The turn ends in an error. */
  | { do: 'fail'; message: string };

/** A permission step's command, and its description after " ## ". */
function permission(arg: string): Extract<FakeStep, { do: 'permission' }> {
  const at = arg.indexOf(' ## ');
  return at < 0 ? { do: 'permission', command: arg } : { do: 'permission', command: arg.slice(0, at).trim(), description: arg.slice(at + 4).trim() };
}

const LINE = /^\s*@fake\s+([a-z]+)(?:\s+(.*))?$/i;
const SUB = /^\s*@@fake\s+(.*)$/i;

/**
 * The steps a message asks for, in order. Unknown steps are skipped, so a typo does nothing rather than something else.
 * After a "task" line, the "@@fake" lines that follow are that task's own script, handed to its Worker as "@fake" lines.
 */
export function parseFakeScript(text: string): FakeStep[] {
  const out: FakeStep[] = [];
  let task: Extract<FakeStep, { do: 'task' }> | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const sub = SUB.exec(raw);
    if (sub) { if (task) task.prompt += `${task.prompt ? '\n' : ''}@fake ${sub[1]}`; continue; }
    const m = LINE.exec(raw);
    if (!m) continue;
    task = null;
    const arg = (m[2] ?? '').trim();
    const [head, ...rest] = arg.split(/\s+/);
    const tail = rest.join(' ');
    switch (m[1].toLowerCase()) {
      case 'say': if (arg) out.push({ do: 'say', text: arg }); break;
      // A reply of several lines (a code block, T-0367). `say` keeps a written "\n", as a Windows path holds one (T-0370).
      case 'lines': if (arg) out.push({ do: 'say', text: arg.replace(/\\n/g, '\n') }); break;
      case 'echo': if (arg) out.push({ do: 'echo', match: arg }); break;
      case 'tool': if (head) out.push({ do: 'tool', name: head, summary: tail || head }); break;
      case 'permission': if (arg) out.push(permission(arg)); break;
      case 'pspermission': if (arg) out.push({ ...permission(arg), tool: 'PowerShell' }); break;
      case 'ask': {
        const [head, ...raw] = arg.split('|').map((s) => s.trim()).filter(Boolean);
        // "~30 " before the question: a deadline in minutes (T-0513).
        const due = /^!?\s*~(\d+)\s+/.exec(head ?? '');
        const question = head?.replace(/^!\s*/, '').replace(/^~\d+\s+/, '');
        const parts = raw.map((o) => o.replace(/^\*\s*/, '').split(' ## '));
        const options = parts.map(([label]) => label.trim());
        const descriptions = parts.map(([, d]) => (d ?? '').trim());
        const rec = raw.find((o) => o.startsWith('*'));
        if (question && options.length >= 2) {
          out.push({
            do: 'ask', question, options, ...(rec ? { recommended: options[raw.indexOf(rec)] } : {}), ...(head.startsWith('!') ? { needsUser: true } : {}),
            ...(descriptions.some(Boolean) ? { descriptions } : {}), ...(due ? { deadline: Number(due[1]) } : {}),
          });
        }
        break;
      }
      case 'asks': {
        const [title, ...qs] = arg.split('||').map((s) => s.trim());
        const questions = qs.map((q) => {
          const [kq, ...raw] = q.split('|').map((s) => s.trim()).filter(Boolean);
          const [key, ...words] = (kq ?? '').split(' ');
          const rec = raw.find((o) => o.startsWith('*'))?.replace(/^\*\s*/, '');
          return { key, question: words.join(' '), options: raw.map((o) => o.replace(/^\*\s*/, '')), ...(rec ? { recommended: rec } : {}) };
        }).filter((q) => q.question && q.options.length >= 2);
        if (title && questions.length >= 2) out.push({ do: 'asks', question: title, questions });
        break;
      }
      case 'recard': {
        const [question, ...options] = arg.split('|').map((s) => s.trim()).filter(Boolean);
        if (question && options.length >= 2) out.push({ do: 'recard', question, options });
        break;
      }
      case 'suggest': {
        const replies = arg.split('|').map((s) => s.split(' ## ').map((x) => x.trim())).filter(([label]) => label).map(([label, text]) => ({ label, ...(text ? { text } : {}) }));
        if (replies.length) out.push({ do: 'suggest', replies });
        break;
      }
      case 'settle': if (arg === 'answered' || arg === 'moot') out.push({ do: 'settle', answered: arg === 'answered' }); break;
      case 'plan': if (arg) out.push({ do: 'plan', plan: arg.replace(/\\n/g, '\n') }); break;
      case 'write': if (head) out.push({ do: 'write', file: head, content: tail.replace(/\\n/g, '\n') }); break;
      case 'commit': out.push({ do: 'commit', message: arg || 'Fake change' }); break;
      case 'wait': out.push({ do: 'wait', ms: Math.min(60_000, Math.max(0, Number(arg) || 0)) }); break;
      case 'until': if (arg) out.push({ do: 'until', file: arg }); break;
      case 'tokens': out.push({ do: 'tokens', n: Math.max(0, Number(arg) || 0) }); break;
      case 'compact': out.push({ do: 'compact' }); break;
      case 'silent': out.push({ do: 'silent' }); break;
      case 'steps': {
        const steps = arg.split('|').map((s) => s.trim()).filter(Boolean);
        if (steps.length) out.push({ do: 'steps', steps });
        break;
      }
      case 'step': if (Number(arg) >= 1) out.push({ do: 'step', n: Math.floor(Number(arg)) }); break;
      case 'task': {
        // "@fake task <repo or -> [skills=<a,b>] [account=<name>] [hold=1] [permission=<ask|safe|all>] [scope=<target|change|keep>] [topic=<label>] <title>" ("_" for spaces in values)
        if (!head || !tail) break;
        let rest = tail;
        const opt = (k: string) => {
          const m = new RegExp(`^${k}=(\\S+)\\s+([\\s\\S]*)$`).exec(rest);
          if (!m) return null;
          rest = m[2];
          return m[1];
        };
        const skills = opt('skills');
        const account = opt('account');
        const hold = opt('hold');
        const permission = opt('permission');
        const sc = opt('scope')?.replace(/_/g, ' ').split('|');
        const topic = opt('topic')?.replace(/_/g, ' ');
        task = { do: 'task', repo: head === '-' ? null : head, title: rest.trim(), prompt: '', ...(skills ? { skills: skills.split(',').filter(Boolean) } : {}), ...(account ? { account } : {}), ...(hold ? { hold: true } : {}), ...(permission ? { permission } : {}), ...(sc ? { scope: { target: sc[0] ?? '', change: sc[1] ?? '', keep: sc[2] ?? '' } } : {}), ...(topic ? { topic } : {}) };
        out.push(task);
        break;
      }
      case 'result': out.push({ do: 'result', text: arg || 'Done.' }); break;
      case 'pr': if (arg) out.push({ do: 'pr', url: arg }); break;
      case 'file': if (arg) out.push({ do: 'file', path: arg }); break;
      case 'link': if (arg) out.push({ do: 'link', url: arg }); break;
      case 'body': if (arg) out.push({ do: 'body', text: arg }); break;
      case 'blocked': out.push({ do: 'blocked', why: arg || 'Blocked.' }); break;
      case 'fail': out.push({ do: 'fail', message: arg || 'Failed.' }); break;
      case 'servers': out.push({ do: 'servers' }); break;
      case 'mcp': if (head) out.push({ do: 'mcp', tool: head }); break;
      case 'sleep': if (arg === 'on' || arg === 'off') out.push({ do: 'sleep', on: arg === 'on' }); break;
      case 'board':
      case 'bot': {
        // "@fake bot dry-run|propose {json}", "@fake board <tool> {json}"
        const board = m[1].toLowerCase() === 'board';
        if (!head) break;
        let args: unknown;
        try { args = tail ? JSON.parse(tail) : {}; } catch { break; }
        if (!args || typeof args !== 'object' || Array.isArray(args)) break;
        if (board) out.push({ do: 'board', tool: head, args: args as Record<string, unknown> });
        else if (head === 'dry-run' || head === 'propose') out.push({ do: 'bot', tool: head, args: args as Record<string, unknown> });
        break;
      }
      default: break;
    }
  }
  return out;
}

/** The turn's last message from its report steps, in the lines a Worker's report is read from. Empty with none. */
export function fakeReport(steps: readonly FakeStep[]): string {
  const lines: string[] = [];
  for (const s of steps) {
    if (s.do === 'result') lines.push(`RESULT: ${s.text}`);
    else if (s.do === 'pr') lines.push(`PR: ${s.url}`);
    else if (s.do === 'file') lines.push(`FILE: ${s.path}`);
    else if (s.do === 'link') lines.push(`LINK: ${s.url}`);
    else if (s.do === 'blocked') lines.push(`BLOCKED: ${s.why}`);
  }
  const body = steps.flatMap((s) => (s.do === 'body' ? [s.text] : []));
  return lines.length && body.length ? `${lines.join('\n')}\n\n${body.join('\n')}` : lines.join('\n');
}

/** A task message without the fake agent's script lines, which hold the links its report is to name (T-0263). */
export const withoutFakeScript = (text: string) => text.split(/\r?\n/).filter((l) => !LINE.test(l)).join('\n');

/** A message with no script still ends its turn with a report, so follow-ups (a pick, an answer) settle. */
export const FAKE_DEFAULT_REPORT = 'RESULT: Done (fake agent).';

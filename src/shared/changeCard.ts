// A change the Dispatcher proposes that only the user's own press puts in place (T-0881): a command the app will run
// later, something removed for good, or a setting that guards money or what runs. The card shows it exactly as it would
// be stored; nothing is stored before its first option is pressed, also while the user is away.
import { redactCommand } from './diagnostics';
import type { Key } from './i18n';

export type Change =
  /** A repository's command ('' clears it). */
  | { kind: 'repoCmd'; repo: string; field: 'setup' | 'run'; from: string; to: string }
  /** A repository taken off the list; `from`: its URL. */
  | { kind: 'repoRemove'; repo: string; from: string }
  /** A saved script: a new one (`id` and `from` null), its new command, or its removal (`to` null). */
  | { kind: 'script'; id: string | null; name: string; repo: string; from: string | null; to: string | null }
  | { kind: 'setting'; key: string; from: unknown; to: unknown };

/** What a card asks to put in place, all of it or nothing. */
export interface ChangeAsk { items: Change[] }

type Say = (key: Key, vars?: Record<string, string | number>) => string;

/** A command longer than this is a file of the repository, not a setting. */
export const REPO_CMD_MAX = 4000;

/** Characters that make a command read as another than it is: controls but tab and newline, and marks with no width or that turn the text around. */
const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u{2800}]/u;

/** Why a command cannot be put on a card, or null. */
export function commandRefusal(cmd: string, max = REPO_CMD_MAX): string | null {
  if (cmd.length > max) return `The command is longer than ${max} characters; put it in a file of the repository and call that.`;
  // `***`: taken from a list that hides the secret, it would be stored over the real one.
  if (cmd.includes('***') || redactCommand(cmd) !== cmd) return 'The command seems to hold a password, a token or a key (or the *** that stands for one). Those never go through this tool: the user writes such a command in the app window themselves.';
  if (HIDDEN.test(cmd.replace(/[\t\n]/g, ''))) return 'The command holds characters that do not show (control or zero-width ones); write it without them.';
  // Off the card's edge, or far below what is seen at first.
  if (/[^\S\n]{40,}\S/.test(cmd) || /\n\s*\n\s*\n\s*\n/.test(cmd)) return 'The command holds long gaps that could push a part of it out of sight; write it without them.';
  return null;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export const sameAsk = (a: ChangeAsk, b: ChangeAsk) => same(a, b);

const removes = (c: Change) => c.kind === 'repoRemove' || (c.kind === 'script' && c.to === null);

/** A setting's value as a card or a tool's result shows it. */
export const shownValue = (v: unknown): string => (typeof v === 'string' ? v || '""' : JSON.stringify(v));

/** The card's title and its two options, the first of which does it. */
export function askWords(say: Say, ask: ChangeAsk): { title: string; yes: string; no: string } {
  const [c] = ask.items;
  const n = ask.items.length;
  const no = say('change.no');
  if (c?.kind === 'repoRemove') return { title: say('change.askRepoRemove', { repo: c.repo }), yes: say('change.yesRemove'), no };
  if (c?.kind === 'script') return { title: say(removes(c) ? 'change.askScriptRemove' : 'change.askScript', { name: c.name, where: c.repo || say('shell.home') }), yes: say(removes(c) ? 'change.yesRemove' : 'change.yesSave'), no };
  if (c?.kind === 'setting') return { title: n > 1 ? say('change.askSettings', { n }) : say('change.askSetting', { key: c.key }), yes: say('change.yesChange'), no };
  return { title: n > 1 ? say('change.askCmds', { n }) : say('change.askCmd', { repo: c?.repo ?? '', what: say(c?.field === 'run' ? 'repo.run' : 'repo.setup') }), yes: say('change.yesSave'), no };
}

/**
 * What would be stored or removed, whole: the card's code. A heading over each command only when there are several. A
 * command the user wrote before may hold a secret, which is hidden here: the card goes to the phone too.
 */
export function askCode(say: Say, ask: ChangeAsk): string {
  const many = ask.items.length > 1;
  return ask.items.map((c) => {
    if (c.kind === 'setting') return `${c.key}: ${shownValue(c.from)} → ${shownValue(c.to)}`;
    if (c.kind === 'repoRemove') return `${c.repo}\n${redactCommand(c.from)}`;
    if (c.kind === 'script') return c.to ?? redactCommand(c.from ?? '');
    const body = c.to || say('change.cleared', { was: redactCommand(c.from) });
    return many ? `# ${c.repo} · ${say(c.field === 'run' ? 'repo.run' : 'repo.setup')}\n${body}` : body;
  }).join(ask.items[0]?.kind === 'setting' ? '\n' : '\n\n');
}

/** The commands it would replace, for the card's details. */
export function askDetail(say: Say, ask: ChangeAsk): string {
  return ask.items.flatMap((c) => {
    if (c.kind === 'repoCmd' && c.from && c.to) return [say('change.was', { what: `${c.repo} · ${say(c.field === 'run' ? 'repo.run' : 'repo.setup')}`, was: redactCommand(c.from) })];
    if (c.kind === 'script' && c.from && c.to) return [say('change.was', { what: c.name, was: redactCommand(c.from) })];
    return [];
  }).join('\n');
}

/**
 * What the answer to the card does: `apply`, nothing (declined), or nothing because something it would replace is no
 * longer what the card showed. `now` reads what an item's place holds, in the shape of its `from`.
 */
export function changeAnswer(ask: ChangeAsk, answer: string, yes: string, now: (c: Change) => unknown): 'apply' | 'declined' | 'changed' {
  if (answer !== yes) return 'declined';
  return ask.items.length && ask.items.every((c) => same(now(c), c.from)) ? 'apply' : 'changed';
}

/** What the Dispatcher hears after the answer. */
export function changeHeard(answer: string, v: 'applied' | 'removing' | 'declined' | 'changed', error = ''): string {
  if (error) return `${answer} (not done: ${error})`;
  if (v === 'applied') return `${answer} (done: it is in place exactly as the card showed)`;
  if (v === 'removing') return `${answer} (the repository is being taken off the list; you hear if that fails)`;
  if (v === 'changed') return `${answer} (not done: what it would replace changed after the card was posted; read it again and ask anew if it is still wanted)`;
  return answer;
}

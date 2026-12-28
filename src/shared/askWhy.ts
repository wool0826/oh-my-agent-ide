// Why a decision needs the user, in one or two short sentences: what is asked (who, which task, which action),
// then why it is not decided without them and what it risks. The decision card, the sidebar row and the
// OS notification all show it. Built from rules; the only agent-written parts are text the agents already
// produce: a Bash call's own description, the advisor's reason it did not answer, and the Dispatcher's `why`.
/* eslint-disable @typescript-eslint/no-explicit-any -- tool input is whatever the model sent, read field by field. */

import type { Key } from './i18n';
import { runsCommand } from './shellWords';
import type { Decision, DecisionReason, Task } from './types';

/** Translate in the UI language: `t` in the main process, `tr` with a fixed language in tests. */
export type Say = (key: Key, vars?: Record<string, string | number>) => string;

type TaskRef = Pick<Task, 'id' | 'title'> & Partial<Pick<Task, 'kind' | 'repo'>>;

const clip = (s: string, n: number) => {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
};

/** `T-0031 "Title"`, short enough for a notification. */
export function taskRef(task: Pick<Task, 'id' | 'title'>): string {
  return `${task.id} "${clip(task.title, 60)}"`;
}

/** The last two parts of a path, which say enough about which file it is. */
function shortPath(p: string) {
  const parts = String(p).split(/[\\/]+/).filter(Boolean);
  return parts.length > 2 ? `…/${parts.slice(-2).join('/')}` : parts.join('/') || String(p);
}

function host(url: string) {
  try { return new URL(url).host || url; } catch { return clip(url, 60); }
}

/** What a tool call does, as a short phrase that fits "{who} wants to {action}". */
export function toolAction(say: Say, tool: string, input: any): string {
  const i = input ?? {};
  if (runsCommand(tool, i)) {
    const cmd = clip(String(i.command ?? ''), 80);
    // Claude Code's shell tools take the model's own one-line description of the command.
    const desc = typeof i.description === 'string' ? clip(i.description, 80) : '';
    return desc ? say('why.act.bashDesc', { cmd, desc }) : say('why.act.bash', { cmd });
  }
  switch (tool) {
    case 'Edit': case 'MultiEdit': case 'Write': case 'NotebookEdit':
      return say('why.act.edit', { path: shortPath(i.file_path ?? i.notebook_path ?? '') });
    case 'Read': case 'Glob': case 'Grep':
      return say('why.act.read', { path: shortPath(i.file_path ?? i.path ?? i.pattern ?? '') });
    case 'WebFetch': return say('why.act.fetch', { host: host(String(i.url ?? '')) });
    case 'WebSearch': return say('why.act.search', { q: clip(String(i.query ?? ''), 60) });
  }
  const mcp = tool.match(/^mcp__(.+?)__(.+)$/);
  if (mcp) return say('why.act.mcp', { tool: mcp[2], server: mcp[1] });
  return say('why.act.tool', { tool });
}

/** Risk phrase for each always-ask rule (src/main/agents/permissions.ts), by the rule's label key. */
const RISK: Partial<Record<Key, Key>> = {
  'ask.forcePush': 'risk.forcePush',
  'ask.pushMain': 'risk.pushMain',
  'ask.drop': 'risk.drop',
  'ask.delete': 'risk.delete',
  'ask.prodDb': 'risk.prodDb',
  'ask.k8s': 'risk.k8s',
  'ask.infra': 'risk.infra',
  'ask.deploy': 'risk.deploy',
  'ask.merge': 'risk.merge',
  'ask.repoDelete': 'risk.repoDelete',
  'ask.apiDelete': 'risk.apiDelete',
  'ask.rmHome': 'risk.rmHome',
  'ask.unread': 'risk.unread',
};

/** What an always-ask rule risks, for its badge's tooltip (T-0397); '' for a rule with no risk phrase. */
export function ruleRisk(say: Say, rule: Key): string {
  const risk = RISK[rule];
  return risk ? say(risk) : '';
}

/** What is known of why a call came to the app. */
export interface AskedFor { rule?: Key | null; blockedPath?: string | null; decisionReason?: string | null; noAuto?: boolean }
/**
 * Why a Worker's call needs approval, in order of what explains it best: an always-ask rule, a path outside the Worker's
 * folders, Claude Code's own reason, or auto mode being unsure, or off on an Ollama server (`noAuto`, T-0399), where
 * every call that is not a read or an edit is asked. The card names it; the switch for `unsure` (T-0717,
 * shared/ollamaPermit.ts) goes by it too.
 */
export function askCause(a: AskedFor): 'rule' | 'blocked' | 'cc' | 'noAuto' | 'unsure' {
  return a.rule ? 'rule' : a.blockedPath ? 'blocked' : a.decisionReason?.trim() ? 'cc' : a.noAuto ? 'noAuto' : 'unsure';
}

/**
 * A Worker's tool call that needs approval, with its cause (askCause; a rule's risk is on the rule's badge, ruleRisk).
 * Claude Code's subtitle on what approving grants (`impact`) follows, except after a rule.
 */
export function permissionReason(say: Say, a: AskedFor & {
  who: string; task: TaskRef | null; tool: string; input: unknown; impact?: string | null;
}): DecisionReason {
  const action = toolAction(say, a.tool, a.input);
  const what = a.task ? say('why.permWhat', { who: a.who, action, task: taskRef(a.task) }) : say('why.permWhatNoTask', { who: a.who, action });
  const cause = askCause(a);
  if (cause === 'rule') return { what, why: say('why.rule', { rule: say(a.rule!) }) };
  const why = cause === 'blocked' ? say('why.blocked', { path: shortPath(a.blockedPath!) })
    : cause === 'cc' ? say('why.cc', { reason: clip(a.decisionReason!, 160) })
    : say(cause === 'noAuto' ? 'why.noAuto' : 'why.unsure');
  const impact = a.impact?.trim() ? clip(a.impact, 160) : '';
  return { what, why: impact ? `${why} · ${impact}` : why };
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** The first sentence of what the Worker said, without Markdown marks; null when it says nothing about a purpose. */
export function firstSentence(text: string | null | undefined, max = 160): string | null {
  const line = String(text ?? '').split(/\n\s*\n|\n(?=\s*(?:[-*#>]|\d+\.)\s)/)[0] ?? '';
  const plain = line.replace(/^\s*(?:[-*+]|\d+\.)\s+/, '').replace(/^\s*(?:#+|>)\s*/, '').replace(/\*\*|__|`/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim();
  const m = plain.match(/^.+?[.!?。](?=\s|$)/u);
  const s = (m ? m[0] : plain).trim();
  // A question to the user, or a word or two, says nothing about why.
  if (s.length < 8 || /[?？]$/.test(s)) return null;
  return clip(s, max);
}

/**
 * Why a Worker's action is needed, not what it does (the reason's `what` already says that): the task's current plan
 * step and the Worker's own words just before it asked. Null when neither is known; the task's title alone is in the
 * reason already. A sentence that only repeats the Bash call's description is dropped.
 */
export function permissionPurpose(say: Say, a: { steps?: { title: string; doneAt: string | null }[] | null; said?: string | null; input?: unknown }): string | null {
  const steps = a.steps ?? [];
  const at = steps.findIndex((s) => !s.doneAt);
  const step = at >= 0 && steps[at].title.trim() ? { n: steps.filter((s) => s.doneAt).length, total: steps.length, step: clip(steps[at].title, 60) } : null;
  let note = firstSentence(a.said);
  const desc = (a.input as any)?.description;
  if (note && typeof desc === 'string' && norm(desc) && (norm(note) === norm(desc) || norm(desc).includes(norm(note)))) note = null;
  if (note && step && norm(note) === norm(step.step)) note = null;
  if (step && note) return say('why.purposeStepNote', { ...step, note });
  if (step) return say('why.purposeStep', step);
  if (note) return say('why.purposeNote', { note });
  return null;
}

/** A plan-first task's plan, waiting for approval before anything changes. */
export function planReason(say: Say, a: { who: string; task: TaskRef | null }): DecisionReason {
  const what = a.task ? say('why.planWhat', { who: a.who, task: taskRef(a.task) }) : say('why.planWhatNoTask', { who: a.who });
  const why = a.task?.kind === 'code' && a.task.repo ? say('why.planCode', { repo: a.task.repo }) : say('why.planOther');
  return { what, why };
}

/**
 * A Worker's question the advisor did not answer; its reason, when it gave one, says why. `checked` false: the advisor
 * never looked (no free account, it failed), so nothing is said about memory (T-0547).
 */
export function questionReason(say: Say, a: { who: string; task: TaskRef | null; advisor?: string | null; checked?: boolean }): DecisionReason {
  const what = a.task ? say('why.questionWhat', { who: a.who, task: taskRef(a.task) }) : say('why.questionWhatNoTask', { who: a.who });
  const basis = a.advisor?.trim();
  return { what, why: basis ? say('why.questionAdvisor', { basis: clip(basis, 200) }) : say(a.checked === false ? 'why.questionUnchecked' : 'why.questionNoMemory') };
}

/** A question the Dispatcher put in the inbox, with the reason it gave. */
export function dispatcherReason(say: Say, why?: string | null): DecisionReason {
  return { what: say('why.dispatcherWhat'), why: why?.trim() ? clip(why, 200) : say('why.dispatcherDefault') };
}

/** CI still fails after the automatic fixes: keep fixing or leave it to the user. */
export function ciReason(say: Say, a: { who: string; task: TaskRef; prNum: string; fixes: number; names: string }): DecisionReason {
  return {
    what: say('why.ciWhat', { num: a.prNum, task: taskRef(a.task), n: a.fixes, names: clip(a.names, 120) }),
    why: say('why.ci', { who: a.who }),
  };
}

/** Both phrases, for a notification or a tooltip. */
export function reasonText(r: DecisionReason): string {
  return `${r.what} · ${r.why}`;
}

/**
 * The OS notification's text. A question asked in words (a Worker's or the Dispatcher's) leads with the question itself,
 * which its reason does not repeat; other decisions show the reason. Decisions saved before reasons keep the old text.
 */
export function notifyText(d: Pick<Decision, 'source' | 'title' | 'questionKey' | 'summary' | 'reason'>): string {
  if (!d.reason) return d.summary?.what || d.title;
  if (d.source === 'dispatcher' || d.questionKey) return `${clip(d.title, 160)}\n${d.reason.why}`;
  return reasonText(d.reason);
}

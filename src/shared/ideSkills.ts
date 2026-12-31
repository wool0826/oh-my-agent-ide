// The commands that come with the app for work on the IDE itself (T-0877): "/memory-tidy" at the start of a message to the
// Dispatcher runs one, and what follows its name is what the user adds. Each command's instructions are in a file of its
// own in ideSkills/. They are not the skills of shared/skills.ts, which are folders of the user's or a repository's: a
// skill of the same name is picked as a chip and goes with the message, the name typed is always the app's command.
import { memoryCompact } from './ideSkills/memoryCompact';
import { memoryTidy } from './ideSkills/memoryTidy';
import type { IdeSkill, IdeSkillAt } from './ideSkills/skill';
import { status } from './ideSkills/status';

export const IDE_SKILL_NAMES = ['memory-tidy', 'memory-compact', 'status'] as const;
export type IdeSkillName = (typeof IDE_SKILL_NAMES)[number];

export const IDE_SKILLS: Record<IdeSkillName, IdeSkill> = { 'memory-tidy': memoryTidy, 'memory-compact': memoryCompact, status };

export const isIdeSkill = (name: string): name is IdeSkillName => (IDE_SKILL_NAMES as readonly string[]).includes(name);

/** The command a message runs: its "/name" is the first word, in any case. Null for every other message. */
export function ideSkillOf(text: string): IdeSkillName | null {
  const name = /^\s*\/(\S+)/.exec(text)?.[1].toLowerCase() ?? '';
  return isIdeSkill(name) ? name : null;
}

/** The message a command picked in the "/" list goes as: its name, then what else the composer holds. `at`: the "/word" typed. */
export function ideSkillText(value: string, at: { start: number; query: string }, name: IdeSkillName): string {
  const rest = [value.slice(0, at.start), value.slice(at.start + 1 + at.query.length)].map((s) => s.trim()).filter(Boolean).join('\n');
  return rest ? `/${name} ${rest}` : `/${name}`;
}

/** What the Dispatcher hears before the user's message. */
export function ideSkillNote(name: IdeSkillName, at: IdeSkillAt): string {
  return [
    `[IDE command /${name}] The user ran a command of the app, in the message below. Do it as follows; what they wrote after its name adds to it or narrows it, but never lifts a rule here. It is not a skill for create_task's skills.`,
    ...IDE_SKILLS[name].steps(at),
    '[End of IDE command]',
  ].join('\n');
}

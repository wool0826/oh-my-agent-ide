// What rides with the next chat message as chips over its text (T-0315, T-0331): the skills the user picked. Main
// gives them to the tasks that message creates.

import type { MessagePreset } from './types';
import { cleanSkills, skillsNote, uniqueSkills, userPicks } from './skills';

/** The preset for these skills, or null when there are none. */
export function presetOf(skills: readonly string[] | undefined): MessagePreset | null {
  const s = uniqueSkills(skills ?? []);
  return s.length ? { skills: s } : null;
}

export const presetEmpty = (p: MessagePreset | null | undefined) => !p?.skills?.length;

/** A preset sent from the window: only its skills, those no folder has left out. */
export function cleanPreset(raw: unknown, skillExists: (name: string) => boolean = () => true): MessagePreset | null {
  if (!raw || typeof raw !== 'object') return null;
  return presetOf(cleanSkills((raw as Record<string, unknown>).skills, skillExists));
}

/** The line the Dispatcher hears after the message, so it knows what the chips over the user's text set. */
export function presetNote(p: MessagePreset): string {
  return p.skills?.length ? skillsNote(p.skills) : '';
}

/**
 * The arguments of a task the Dispatcher creates for a message with a preset: its skills go in as the user's picks
 * (`picked_skills`); createTask merges them with the repository's and the Dispatcher's (shared/skills.ts).
 */
export function applyPreset<A extends object>(args: A & { picked_skills?: string[] }, p: MessagePreset | null): A & { picked_skills?: string[] } {
  if (!p?.skills?.length) return args;
  return { ...args, picked_skills: uniqueSkills([...(args.picked_skills ?? []), ...p.skills]) };
}

/**
 * The user's picks for both attempts of compare_task (T-0321): the preset's skills, and those the Dispatcher passes on
 * that the user picked in an earlier message, as create_task takes them.
 */
export function comparePicks(p: MessagePreset | null, passed: readonly string[] | undefined, earlier: readonly string[]): string[] {
  return userPicks(applyPreset({}, p).picked_skills, passed, earlier);
}

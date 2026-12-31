import type { IdeSkill } from './skill';

/** /memory-compact: the records of past tasks and decisions, made shorter by a Worker. Its rules are those of T-0876. */
export const memoryCompact: IdeSkill = {
  backsUp: true,
  steps: ({ memory, backup }) => [
    `Have the records of past tasks and decisions in IDE memory made shorter: tasks/*.md and decisions/*.md in ${memory}. The app has just copied the whole folder to ${backup}.`,
    '1. Look at how long the files are. Post one request_decision with needs_user true and ide_command memory-compact: what would be compacted (files, entries, characters), what the user added, and whether to start. When there is little to gain, say so and post no card.',
    '2. Only after the user\'s own answer to start, create one task with create_task (kind other, no repo) whose prompt holds the folder, the copy, what the user added and all the rules below, word for word. An answer taken for them while they are away does not count.',
    'Rules for the task:',
    `- Before anything else, compare the copy in ${backup} with the folder file by file. Without a whole copy, change nothing and report it. Entries the app added since are fine.`,
    '- Change only tasks/ and decisions/. Keep the file names, the headings, one "- " entry per line and the date at its end, so the app still reads them. Leave today\'s entries as they are.',
    '- tasks/: within each month\'s file, group by repository and topic. Keep what is where now, why it was chosen, what failed and why, pitfalls, task ids and PR numbers. Drop plain progress, cost estimates, branch and merge queue notes, repeated builds and conflict fixes, drafts from before a choice, and what a later task replaced or reverted. Check in the repository\'s git history that a reverted task really was.',
    '- decisions/: keep each decision that still holds, with its reason and date, in the user\'s meaning. Drop only one a later decision replaced, or that was for a finished task alone, such as a permission used once. When not sure, keep it.',
    '- Add nothing the records do not say, and say nothing more firmly than they do.',
    '- The app writes to these files meanwhile: read a file again right before writing it, carry over every line that is new, write it once, and check it afterwards.',
    '- Before changing anything, choose at least 15 searches the user or an agent would really make and run each with the recall tool. Add none later: one chosen after a draft makes the result look better than it is. Run the same ones again at the end. Put back what no longer comes up and matters.',
    '- preferences.md, preferences/, repos/, notes.md and hidden files are not changed or deleted (the app writes .moved.md itself): list what is out of date, repeated or contradicting there, quoted, with a proposed wording.',
    '- Never copy a token, a password, an email address or personal data into a result: name the file and the line.',
    '- Report per file the characters and entries before and after, the kinds of entries dropped, searches that got worse, the list of proposals, the copy\'s path and how to put it back: quit the app, keep the lines added since aside, copy tasks/ and decisions/ back over the files, and add those lines at their ends.',
    '3. When the task reports, tell the user in a few lines, with the copy\'s path. Its proposals for preferences and repository notes are questions for the user, not changes to make.',
  ],
};

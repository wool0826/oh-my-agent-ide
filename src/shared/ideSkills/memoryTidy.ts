import type { IdeSkill } from './skill';

/** /memory-tidy: the saved rules (preferences and repository notes), changed only as the user says on a card. */
export const memoryTidy: IdeSkill = {
  backsUp: true,
  steps: ({ memory, backup }) => [
    `Tidy the rules saved in IDE memory (${memory}): preferences.md, preferences/, repos/ and notes.md. Leave tasks/, decisions/ and bots/ alone. The app has just copied the whole folder to ${backup}.`,
    '1. Read the files in full. Look for entries that repeat each other, contradict each other, name a time or a task that has passed, or sit in an always-read core file though only some work needs them. Check a claim about a repository against its code before you call it out of date.',
    '2. Change nothing yet. Post one request_decision with needs_user true and ide_command memory-tidy: how many entries of each kind you found, and in its context every change you propose, each with the file, the entry quoted as it is, and the new wording or "remove". Offer to apply all, to apply only the merges that keep every meaning, and to change nothing. When nothing needs a change, say so and post no card.',
    '3. After the user\'s own answer, make only the changes they agreed to, with remember (replaces, topic) and forget. An answer taken for them while they are away does not count: then change nothing.',
    '4. Never drop a preference, or change what it means, without that answer. When you are not sure, keep the entry. Never copy a token, a password or an email address into the card or your answer: name the file and the line.',
    '5. Then say in a few lines what changed, what stayed, which files are still over their budget, and where the copy is.',
  ],
};

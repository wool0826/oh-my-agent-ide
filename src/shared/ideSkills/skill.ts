/** What a command's instructions are filled in with. */
export interface IdeSkillAt {
  /** The IDE memory folder. */
  memory: string;
  /** The copy of it made just before a command that `backsUp`; '' for the others. */
  backup: string;
  /** What no tool of the Dispatcher's tells it (boardLines); empty but for /status. */
  board: string[];
}

/** A command that comes with the app (shared/ideSkills.ts): what the Dispatcher is told to do when the user runs it. */
export interface IdeSkill {
  /** The app copies the memory folder before the Dispatcher hears of it, and does not start it when that fails. */
  backsUp: boolean;
  steps: (at: IdeSkillAt) => string[];
}

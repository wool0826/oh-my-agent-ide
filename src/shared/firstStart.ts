// The first start (T-0651): the chat with the steps to get started, before there is an account and anything was said.

/** The window starts on the steps: no account, and an empty chat to show them in. */
export const gettingStarted = (setupNeeded: boolean, said: number) => setupNeeded && said === 0;

export type SetupStepId = 'tools' | 'account' | 'repo';

export interface SetupStep {
  id: SetupStepId;
  done: boolean;
  /** The launch checks have not answered yet: neither done nor something to do. */
  checking: boolean;
  /** The step to take now, ringed. */
  cur: boolean;
}

/** The three steps, in order. `toolsFailed`: how many launch checks failed, undefined until they have run. */
export function setupSteps(s: { setupNeeded: boolean; toolsFailed: number | undefined; repos: number }): SetupStep[] {
  const steps: SetupStep[] = [
    { id: 'tools', done: s.toolsFailed === 0, checking: s.toolsFailed === undefined, cur: false },
    { id: 'account', done: !s.setupNeeded, checking: false, cur: false },
    { id: 'repo', done: s.repos > 0, checking: false, cur: false },
  ];
  const next = steps.find((x) => !x.done && !x.checking);
  if (next) next.cur = true;
  return steps;
}

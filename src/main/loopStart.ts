import { automations } from './automations';
import { createDecision, editDecision } from './decisions';
import { t } from './i18n';
import { loops } from './loops';
import { store } from './store';
import { dispatcherReason } from '../shared/askWhy';
import { dispatcherBrief } from '../shared/brief';
import { againStart, blockText, editStart, newStart, startCardBlock, stepLines, type StartEdit } from '../shared/loopStart';
import { limitsText, loopOn, startError } from '../shared/loops';
import type { Decision, LoopLimits, LoopStart } from '../shared/types';

const openCard = (repo: string) => store.data.decisions.find((d) => d.status === 'pending' && d.loopStart?.repo === repo);

/** Asks the user to start a loop (T-0687): a card with its steps, repository and limits. A card open for the repository is changed instead. */
export function askStart(x: { repo: string; steps: string[]; title?: string; limits: LoopLimits }): { id: string; again: boolean; start: LoopStart } {
  const repo = store.repo(x.repo)?.name;
  if (!repo) throw new Error(`No registered repository named "${x.repo}".`);
  const steps = x.steps.map((s) => s.trim()).filter(Boolean);
  const why = startError({ repo, steps, limits: false }, automations.loops());
  if (why) throw new Error(why);
  const now = { ...x, repo, steps };
  const open = openCard(repo);
  if (open) {
    const start = againStart(open.loopStart!, now);
    editDecision(open.id, { loopStart: start, detail: stepLines(steps) });
    return { id: open.id, again: true, start };
  }
  const start = newStart(now);
  // Not tied to the turn's messages: words in the chat are no press on Start.
  const card = createDecision({
    source: 'dispatcher', workerId: null, taskId: null, title: t('loop.start.title'), detail: stepLines(steps), code: null, questionKey: null,
    options: [{ label: t('loop.start.yes') }, { label: t('loop.start.no') }], msgs: [], userOnly: true,
    reason: dispatcherReason(t, start.title), brief: dispatcherBrief({}), loopStart: start,
  });
  return { id: card.id, again: false, start };
}

/** The steps of a loop that is over, asked again with no limit filled in. A card open for the repository is left as it is. */
export function repeatStart(id: string): string {
  const { title, loop } = loops.get(id);
  return openCard(loop.repo)?.id ?? askStart({ title, repo: loop.repo, steps: loop.steps, limits: {} }).id;
}

/** The user changed one thing on the card. */
export function changeStart(id: string, edit: StartEdit) {
  const d = store.data.decisions.find((x) => x.id === id && x.status === 'pending');
  if (!d?.loopStart) return;
  const next = editStart(d.loopStart, edit, Date.now());
  if (next.repo !== d.loopStart.repo) {
    if (!store.repo(next.repo)) return;
    if (openCard(next.repo)) throw new Error(t('loop.no.card', { repo: next.repo }));
  }
  d.loopStart = next;
  store.changed();
}

const isStart = (d: Decision, ans: string) => ans === d.options[0]?.label;

/** Refuses Start while something keeps the loop from starting: the card stays open, and the window says why. */
export function checkStart(d: Decision, ans: string) {
  if (!d.loopStart || !isStart(d, ans)) return;
  if (!store.repo(d.loopStart.repo)) throw new Error(t('loop.no.repo', { repo: d.loopStart.repo }));
  const no = startCardBlock(d.loopStart, automations.loops().map(loopOn), Date.now());
  if (no) throw new Error(blockText(t, no));
}

/** The card's answer: Start starts the loop, Cancel does not. False for the user's own words, which the Dispatcher acts on. */
export function answerStart(d: Decision, ans: string): boolean {
  const s = d.loopStart!;
  if (isStart(d, ans)) {
    const a = loops.begin(s);
    store.pushUpdate(`The user started loop ${a.id} "${a.title}" on ${a.loop.repo} from its start card. Limits: ${limitsText(a.loop.limits)}. Its steps come to you as messages; do not start on them now.`);
    return true;
  }
  if (ans !== d.options[1]?.label) return false;
  store.pushUpdate(`The user cancelled the start card of the loop "${s.title}" on ${s.repo}: it did not start. Do not ask again unless they bring it up.`);
  return true;
}

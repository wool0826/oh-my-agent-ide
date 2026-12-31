// The user's answer to a card that asks for a change (T-0881, rules in shared/changeCard.ts): its first option puts in
// place exactly what the card showed, by the same functions the window uses.
import { dispatcher } from './agents/dispatcher';
import { log } from './log';
import { takeOffRepo } from './repoRemove';
import { updateRepo } from './repos';
import { addScript, removeScript, updateScript } from './scripts';
import { putSettings, settingNow } from './settingsSave';
import { store } from './store';
import { changeAnswer, changeHeard, type Change } from '../shared/changeCard';
import { sameScript } from '../shared/scripts';
import type { Decision } from '../shared/types';

/** What the place of a change holds now, in the shape of its `from`; undefined when the place is gone. */
function now(c: Change): unknown {
  if (c.kind === 'setting') return settingNow(c.key);
  if (c.kind === 'script') {
    const list = store.data.scripts ?? [];
    if (c.id === null) return list.some((s) => sameScript(s, c)) ? undefined : null;
    const s = list.find((x) => x.id === c.id);
    return s && sameScript(s, c) ? s.cmd : undefined;
  }
  const r = store.repo(c.repo);
  return !r ? undefined : c.kind === 'repoRemove' ? r.url : r[c.field] ?? '';
}

function put(c: Change) {
  if (c.kind === 'repoCmd') updateRepo(c.repo, { [c.field]: c.to });
  else if (c.kind === 'script') {
    if (c.to === null) removeScript(c.id!);
    else if (c.id === null) addScript({ name: c.name, repo: c.repo, cmd: c.to });
    else updateScript(c.id, { name: c.name, repo: c.repo, cmd: c.to });
  } else if (c.kind === 'repoRemove') {
    void takeOffRepo(c.repo).then((kept) => {
      if (kept.length) store.pushUpdate(`${c.repo} is off the list. The worktrees of ${kept.join(', ')} stayed: they hold uncommitted changes.`);
      dispatcher.refreshContext();
    }, (e) => store.pushUpdate(`${c.repo} could not be taken off the list: ${(e as Error).message}`));
  }
}

/** What the Dispatcher hears of the answer, the change made when it was the first option. */
export function answerChangeCard(d: Decision, answer: string): string {
  const ask = d.change;
  if (!ask) return answer;
  const v = changeAnswer(ask, answer, d.options[0]?.label ?? '', now);
  log.info('change card', `${d.id}: ${v}`);
  if (v !== 'apply') return changeHeard(answer, v);
  try {
    putSettings(ask.items.flatMap((c) => (c.kind === 'setting' ? [c] : [])));
    for (const c of ask.items) put(c);
  } catch (e) {
    return changeHeard(answer, 'applied', (e as Error).message);
  }
  return changeHeard(answer, ask.items.some((c) => c.kind === 'repoRemove') ? 'removing' : 'applied');
}

// The Dispatcher's cards that belong to a loop (T-0686): those of its own turn, and those on a mock-up it had made.

import { loops } from '../../loops';
import { store } from '../../store';
import { toRef } from '../../../shared/decisionRefs';
import { usersPick } from '../../../shared/loops';
import { mockupTaskOf } from '../../../shared/mockupPick';
import type { Decision } from '../../../shared/types';
import type { Dispatcher } from '../dispatcher';
import * as cards from './cards';

type Ask = Parameters<typeof cards.postDecision>[1];

/** The loop whose mock-up the card is about, found the way the card finds its mock-up task. */
function mockupLoop(a: Ask): string | null {
  const refs = (a.refs ?? []).flatMap((r) => toRef(r.link, r.name, r.option?.trim()) ?? []);
  const id = mockupTaskOf(a.mockup_task_id, refs, store.data.tasks);
  return (id && store.task(id)?.loop?.id) || null;
}

/** request_decision: a loop's card is only the user's to answer, and the loop keeps it. Any other is posted as it is. */
export function postDecision(disp: Dispatcher, a: Ask): Decision {
  const loop = disp.turnLoop() ?? mockupLoop(a);
  if (!loop) return cards.postDecision(disp, a);
  const card = cards.postDecision(disp, usersPick(a));
  loops.noteCard(loop, card);
  return card;
}

import { handle } from './handle';
import { away } from '../away';
import { changeStart, repeatStart } from '../loopStart';
import { loops } from '../loops';
import type { StartEdit } from '../../shared/loopStart';

/** Loops (T-0687): their card in the sidebar and the start card. All of it is the user's own press. */
export function registerLoopIpc() {
  handle('loop:pause', (id: string) => { away.userHere(); return loops.pause(String(id), 'user'); });
  handle('loop:resume', (id: string) => { away.userHere(); return loops.resume(String(id), 'user'); });
  handle('loop:stop', (id: string, when: 'now' | 'after') => { away.userHere(); return loops.stop(String(id), when === 'after' ? 'after' : 'now', 'user'); });
  // One that is over: its card put away, or its steps asked again on a start card.
  handle('loop:hide', (id: string) => loops.hide(String(id)));
  handle('loop:again', (id: string) => repeatStart(String(id)));
  handle('loop:card', (id: string, edit: StartEdit) => { away.userHere(); changeStart(String(id), edit); });
}

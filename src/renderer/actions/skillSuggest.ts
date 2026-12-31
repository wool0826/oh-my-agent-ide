// What the "Save as a skill?" card and its draft do (T-0875).
import { call } from '../ui/core';
import { closeDraft, openDraft, pickWhere, saveDraft } from '../ui/skillSuggest';

export async function skillSuggestAct(a: string, el: HTMLElement, e: Event, pass: () => void) {
  const id = el.dataset.id ?? '';
  switch (a) {
    case 'sks-no': await call('skillOffer:dismiss', id); break;
    case 'sks-draft': openDraft(id); break;
    case 'sks-close': closeDraft(); break;
    case 'sks-where': pickWhere(el); break;
    case 'sks-save': await saveDraft(); break;
    // Another module's action: said before the first await, so act() goes on in the same step.
    default: pass();
  }
}

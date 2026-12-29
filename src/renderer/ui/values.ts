// The numbers of Settings › UI values on the page (T-0760): on the window, and in the editor's example with its own.
import { uiValuesCss, type UiNumbers } from '../../shared/uiValues';
import { setValues } from '../palette';
import { refitFields } from './field';
import { glideSoon } from './segments';

/** Puts them in use; what script measured (the pills, the fields' heights) is measured again when one changed. */
export function applyValues(n: UiNumbers | undefined) {
  if (!setValues(uiValuesCss(n))) return;
  glideSoon(false);
  refitFields();
}

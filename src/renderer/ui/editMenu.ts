// Cut, Copy and Paste in the right-click menu of a text field (shared/editMenu.ts has the rule). The commands run in
// the main process, on the field with the focus: a page may not read the clipboard by itself.
import { EDIT_CMDS, editCommands, type EditCmd } from '../../shared/editMenu';
import { call, isMac, t } from './core';
import { TEXT_FIELD } from './field';
import { mrow } from './popup';

type Field = HTMLInputElement | HTMLTextAreaElement;

const ICON: Record<EditCmd, string> = { cut: 's-cut', copy: 's-copy', paste: 's-paste' };
const KEY: Record<EditCmd, string> = { cut: 'X', copy: 'C', paste: 'V' };

/** The field the open menu is for. */
let field: Field | null = null;

/** Whether some of its text is selected; a number field does not say, so any text in it counts. */
const hasSelection = (x: Field) => (x.selectionStart === null ? !!x.value : x.selectionStart !== x.selectionEnd);

/** The menu of the text field at `target`, or null when there is none (the terminal has keys of its own). */
export function editMenu(target: Element): { field: HTMLElement; html: string } | null {
  const x = target.closest<Field>(TEXT_FIELD);
  if (!x || x.closest('.xterm')) return null;
  const can = editCommands({ type: x.type, readOnly: x.readOnly, disabled: x.disabled, selected: hasSelection(x) });
  if (!can) return null;
  field = x;
  const html = EDIT_CMDS.map((c) => mrow({
    label: t(`edit.${c}`), icon: ICON[c], action: 'edit-do', attrs: ` data-v="${c}"`,
    key: `${isMac ? '⌘' : 'Ctrl'} ${KEY[c]}`, disabled: !can[c], close: true,
  })).join('');
  return { field: x, html };
}

export async function doEdit(cmd: EditCmd) {
  // A draw may have taken the field away: the command would go to whatever has the focus.
  if (!field?.isConnected) return;
  if (document.activeElement !== field) field.focus({ preventScroll: true });
  await call('edit:do', cmd);
}

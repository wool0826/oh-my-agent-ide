// The right-click menu of a text field: which of Cut, Copy and Paste it can do.

export const EDIT_CMDS = ['cut', 'copy', 'paste'] as const;
export type EditCmd = (typeof EDIT_CMDS)[number];

/** What the rule looks at. `type` is the input's type, 'textarea' for one. */
export interface EditField { type: string; readOnly: boolean; disabled: boolean; /** Some of its text is selected. */ selected: boolean }

/** The fields that hold typed text; a slider, a colour or a file field has no such menu. */
const TYPED = new Set(['textarea', 'text', 'search', 'url', 'tel', 'email', 'password', 'number']);

/** What each command can do in the field, or null when it is no text field in use. A password never leaves its field. */
export function editCommands(f: EditField): Record<EditCmd, boolean> | null {
  if (f.disabled || !TYPED.has(f.type)) return null;
  const copy = f.selected && f.type !== 'password';
  return { cut: copy && !f.readOnly, copy, paste: !f.readOnly };
}

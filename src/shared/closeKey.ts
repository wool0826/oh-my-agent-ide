// Ctrl+W (Cmd+W on macOS) closes the closable part of the window that has the focus (T-0313), never the window.
// The window catches the key before the page and the menu do (main/index.ts, before-input-event), so a terminal tab
// with the focus does not hand it to its shell and the default menu's Close does not shut the app; the page then
// asks closeAction what to close (ui/closeKey.ts: closeFocused).

/** The part of a key press the match reads: Electron's `Input` or a page KeyboardEvent, in Electron's names. */
export interface CloseInput {
  type?: string; key: string; code: string; shift: boolean; control: boolean; meta: boolean; alt: boolean;
  /** The key is held and this is its auto-repeat (Electron `isAutoRepeat`, a page event's `repeat`). */
  repeat?: boolean;
  /** An IME is composing (Electron `isComposing`, a page event's `isComposing`): the key belongs to it. */
  composing?: boolean;
}

/**
 * Ctrl+W, or Cmd+W on macOS, with no other modifier. W by the character typed, so another layout's W counts; by its
 * place when the layout types no Latin letter there (Korean, Russian), as the menus of most apps do.
 */
export function isCloseKey(i: CloseInput, platform: string): boolean {
  if ((i.type ?? 'keyDown') !== 'keyDown' || i.alt || i.shift) return false;
  const mod = platform === 'darwin' ? i.meta && !i.control : i.control && !i.meta;
  if (!mod) return false;
  const k = i.key.toLowerCase();
  return k === 'w' || (!/^[a-z]$/.test(k) && i.code === 'KeyW');
}

/**
 * What to do with a key press for Ctrl/Cmd+W (T-0321):
 * - close: the first press closes what has the focus;
 * - eat: the auto-repeat of a held close key is stopped and does nothing, so holding it does not answer the
 *   confirm it just opened or close tab after tab;
 * - pass: not the close key, or an IME is composing: the key goes on as usual.
 */
export type CloseKeyEffect = 'close' | 'eat' | 'pass';

export function closeKeyEffect(i: CloseInput, platform: string): CloseKeyEffect {
  if (i.composing || !isCloseKey(i, platform)) return 'pass';
  return i.repeat ? 'eat' : 'close';
}

/**
 * Where the focus is, as the page sees it:
 * - side: the side question's tab of the dock; terminal: the terminal's tab of the dock;
 * - inspector: the right sidebar (its Files previews, inbox, memos and the rest);
 * - session / pair: the selected Worker pane or the one beside it (their composers too);
 * - other: the chat, its composer, the left sidebar or nothing.
 */
export type CloseWhere = 'side' | 'terminal' | 'inspector' | 'session' | 'pair' | 'other';

export interface CloseFocus {
  /** A popover, menu, palette, dialog or the Settings sheet is open: the top one closes first, as with Esc. */
  layer: boolean;
  where: CloseWhere;
  /** Two Worker panes are on screen. */
  split: boolean;
  /** The terminal's shell tabs (0 in its line mode), and whether the one showing still runs. */
  tabs: number;
  tabLive: boolean;
}

export type CloseAction =
  | { do: 'layer' }
  | { do: 'side' }
  /** The terminal panel itself: its line mode, or a dock with no tab. */
  | { do: 'terminal' }
  /** The tab showing; `ask` first while its shell runs. The last tab takes the panel with it. */
  | { do: 'tab'; ask: boolean }
  | { do: 'inspector' }
  /** Back to one Worker pane: `close` names the pane that goes; the one with the focus stays. */
  | { do: 'split'; close: 'pair' | 'sel' }
  | { do: 'none' };

/** What Ctrl/Cmd+W closes for the focus `f`. */
export function closeAction(f: CloseFocus): CloseAction {
  if (f.layer) return { do: 'layer' };
  switch (f.where) {
    case 'side': return { do: 'side' };
    case 'terminal': return f.tabs > 0 ? { do: 'tab', ask: f.tabLive } : { do: 'terminal' };
    case 'inspector': return { do: 'inspector' };
    // Leaving the split keeps the Worker the user is in and closes the other pane.
    case 'session': return f.split ? { do: 'split', close: 'pair' } : { do: 'none' };
    case 'pair': return f.split ? { do: 'split', close: 'sel' } : { do: 'none' };
    default: return { do: 'none' };
  }
}

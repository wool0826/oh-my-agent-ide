// The list of keyboard shortcuts (K1): opened with Ctrl/Cmd+/ or from the palette, closed with Escape.
import { type Key } from '../../shared/i18n';
import { $, esc, isMac, S, t, ui } from './core';
import { dlgHead, tile } from './popup';
import { layerClose, layerOpen } from './layer';
import { publishKeys } from './exportMd';

/** One row: what it does, then its keys. A key list of strings is shown as separate keys; '+' joins them on Windows. */
function row(label: string, keys: string[]) {
  return `<div class="keys-r"><span>${esc(label)}</span><span class="keys-k">${keys.map((k) => `<kbd>${esc(k)}</kbd>`).join('')}</span></div>`;
}

export function shortcutsHtml() {
  const mod = isMac ? '⌘' : 'Ctrl';
  const group = (title: Key, rows: string) => `<section class="keys-g"><h3>${t(title)}</h3>${rows}</section>`;
  return group('keys.dec', [
    row(t('keys.allow'), ['↵']),
    row(t('deny'), ['D']),
    row(t('allowTask'), ['T']),
    row(t('keys.pick'), ['1–9']),
    row(t('keys.move'), ['↓', '↑']),
  ].join('')) + group('keys.chat', [
    row(t('chat.reply'), ['R']),
    row(t('chat.mark'), ['B']),
  ].join('')) + group('keys.worker', [
    row(t('keys.publish'), publishKeys()),
    row(t('keys.paneStep'), ['F6']),
  ].join('')) + group('keys.changes', [
    row(t('keys.fileStep'), ['J', 'K']),
    row(t('diff.seen'), ['V']),
    row(t('keys.layout'), ['S']),
  ].join('')) + group('keys.viewer', [
    row(t('keys.viewerStep'), ['←', '→']),
  ].join('')) + group('keys.composer', [
    row(t('keys.history'), ['↑']),
    row(t('keys.slash'), ['/']),
    row(t('keys.mention'), ['@']),
    row(t('keys.chipErase'), ['⌫']),
    row(t('keys.attach'), [mod, 'U']),
    ...(S?.settings.voiceOn ? [row(t('keys.voice'), [mod, isMac ? '⇧' : 'Shift', 'M'])] : []),
  ].join('')) + group('keys.queue', [
    row(t('side.qOrder'), [isMac ? '⌥' : 'Alt', '↑↓']),
    row(t('side.qTop'), isMac ? ['⇧', '⌥', '↑'] : ['Alt', 'Shift', '↑']),
    row(t('side.qPin'), ['P']),
    row(t('side.qRowMenu'), isMac ? ['⇧', 'F10'] : ['Shift', 'F10']),
  ].join('')) + group('keys.results', [
    row(t('side.qRowMenu'), isMac ? ['⇧', 'F10'] : ['Shift', 'F10']),
    row(t('open.worker'), ['↵']),
  ].join('')) + group('keys.board', [
    row(t('keys.boardMove'), ['←→↑↓']),
    row(t('keys.boardOpen'), ['↵']),
  ].join('')) + group('keys.any', [
    row(t('next.tip'), [mod, 'I']),
    row(t('next.prev'), isMac ? ['⇧', '⌘', 'I'] : ['Ctrl', 'Shift', 'I']),
    row(t('keys.input'), [mod, 'L']),
    row(t('keys.find'), [mod, 'K']),
    row(t('keys.openEditor'), [mod, 'O']),
    row(t('pane.beside'), [mod, '\\']),
    row(t('keys.findSaid'), [mod, 'F']),
    row(t('keys.view'), [mod, '1–8']),
    row(t('keys.close'), [mod, 'W']),
    row(t('keys.usage'), isMac ? ['⇧', '⌘', 'U'] : ['Ctrl', 'Shift', 'U']),
    row(t('awm.mode'), isMac ? ['⇧', '⌘', 'A'] : ['Ctrl', 'Shift', 'A']),
    row(t('sq.title'), [mod, 'J']),
    row(t('term.title'), [isMac ? '⌃' : 'Ctrl', '`']),
    row(t('cmdk.side'), [mod, 'B']),
    row(t('cmdk.ins'), isMac ? ['⌥', '⌘', 'B'] : ['Ctrl', 'Alt', 'B']),
    row(t('set.title'), [mod, ',']),
    row(t('keys.undo'), [mod, 'Z']),
    row(t('keys.list'), [mod, '/']),
  ].join(''));
}

/** Draws the sheet in the shared dialog layer (#dlg); its Tab stays inside, as for every modal dialog. */
/** Read from the layer itself: the other dialogs redraw #dlg without telling this module. */
export function shortcutsOpen() {
  const root = $('#dlg');
  return !root.hidden && root.dataset.key === 'keys';
}

export function openShortcuts() {
  const root = $('#dlg');
  if (ui.confirmAsk || ui.cancelAsk || !root.hidden) return;
  // Another dialog may have taken this one's place without closing it: start from where the focus is now.
  layerClose('keys', false);
  layerOpen('keys');
  root.dataset.key = 'keys';
  root.innerHTML = `<div class="dlg-back" data-action="keys-close"></div>
  <div class="dlg keys" role="dialog" aria-modal="true" aria-labelledby="keys-t">
    ${dlgHead({ id: 'keys-t', title: t('keys.title'), lead: tile('s-key'), close: 'keys-close' })}<div class="pp-bd">${shortcutsHtml()}</div>
  </div>`;
  root.classList.add('opening');
  root.hidden = false;
  root.querySelector<HTMLButtonElement>('.pp-hd .ubtn')?.focus();
}

export function closeShortcuts() {
  if (!shortcutsOpen()) return;
  const root = $('#dlg');
  root.hidden = true;
  root.innerHTML = '';
  root.dataset.key = '';
  layerClose('keys');
}

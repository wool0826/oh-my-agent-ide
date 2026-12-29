// A colour theme on the page (T-0244): its base look on <html data-theme> and its tokens over that base as one style
// element (its changed sizes are another, T-0760); the main window and the quick window both use it.

/** Fired on the document when the palette changed (what reads tokens in script, like the terminal, reads them again). */
export const PALETTE_EVENT = 'oma-palette';

/** The numbers changed in Settings › UI values over tokens.css (`css` from shared/uiValues.ts uiValuesCss); false: no change. */
export function setValues(css: string): boolean {
  let el = document.getElementById('values-css') as HTMLStyleElement | null;
  if ((el?.textContent ?? '') === css) return false;
  if (!el) { el = document.createElement('style'); el.id = 'values-css'; document.head.appendChild(el); }
  el.textContent = css;
  return true;
}

/** Puts a theme's palette over the base on <html data-theme>: `css` from shared/themes.ts paletteCss, `id` names it. */
export function setPalette(css: string, id = '') {
  const root = document.documentElement;
  let el = document.getElementById('palette-css') as HTMLStyleElement | null;
  if (!css) {
    if (!el) return;
    el.remove();
    delete root.dataset.palette;
    document.dispatchEvent(new Event(PALETTE_EVENT));
    return;
  }
  if (!el) {
    el = document.createElement('style');
    el.id = 'palette-css';
    document.head.appendChild(el);
  }
  if (el.textContent === css && root.dataset.palette === (id || 'on')) return;
  el.textContent = css;
  root.dataset.palette = id || 'on';
  document.dispatchEvent(new Event(PALETTE_EVENT));
}

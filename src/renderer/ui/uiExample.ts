// The frame of the example screen in Settings › UI values (T-0760): the app's own page (index.html) with example.ts in
// place of app.ts, written into an empty frame. It is drawn at its true size and scaled as a whole.
import type { Example, ExampleLook, ExampleRect } from '../example';
import page from '../index.html';
import type { UiScreen } from '../../shared/uiValues';
import { ide, lang } from './core';

const FRAME_EDGE = 6;

export class ExampleFrame {
  private frame: HTMLIFrameElement | null = null;
  private example: Example | null = null;

  /** `box` holds `.uv-fr`, which the frame fills; `heard` gets the width a chat bubble may take; `failed`: it could not be drawn. */
  constructor(private readonly box: HTMLElement, private readonly title: string, private readonly heard: (room: number) => void, private readonly ready: () => void, private readonly failed: () => void) {}

  open() {
    const f = document.createElement('iframe');
    f.setAttribute('aria-label', this.title);
    f.tabIndex = -1;
    f.dataset.platform = ide.platform;
    this.box.querySelector('.uv-fr')!.append(f);
    this.frame = f;
    const doc = f.contentDocument!;
    doc.open();
    doc.write(page.replace('src="app.js"', 'src="example.js"'));
    doc.close();
    f.addEventListener('load', () => {
      const x = f.contentWindow?.example;
      if (this.frame !== f) return;
      if (!x) { this.failed(); return; }
      this.example = x;
      x.start(lang(), this.heard);
      this.ready();
    });
  }
  close() {
    this.frame?.remove();
    this.frame = this.example = null;
  }

  show(s: UiScreen) { this.example?.show(s); }
  draw(l: ExampleLook) { this.example?.draw(l); }
  mark(selector: string) { const r = this.example?.mark(selector); if (r) this.reach(r); }

  /** Sizes the frame for a window `width` px wide: scaled to fit the box, or at full size, scrolled. */
  size(width: number, full: boolean) {
    const f = this.frame, w = this.box.clientWidth - FRAME_EDGE, h = this.box.clientHeight - FRAME_EDGE;
    if (!f || w < 50 || h < 50) return;
    const height = Math.round(width * Math.max(0.5, Math.min(0.72, h / w)));
    const scale = full ? 1 : Math.min(w / width, h / height, 1);
    f.style.cssText = `width:${width}px;height:${height}px;transform:scale(${scale})`;
    (f.parentElement as HTMLElement).style.cssText = `width:${width * scale}px;height:${height * scale}px;left:${Math.max(0, (w - width * scale) / 2)}px`;
    this.box.classList.toggle('full', full);
  }

  /** At full size, brings a marked part into the box when it is outside. */
  private reach(r: ExampleRect) {
    const b = this.box;
    if (!b.classList.contains('full')) return;
    const inX = r.x >= b.scrollLeft && r.x + Math.min(r.w, b.clientWidth) <= b.scrollLeft + b.clientWidth;
    const inY = r.y >= b.scrollTop && r.y + Math.min(r.h, b.clientHeight) <= b.scrollTop + b.clientHeight;
    if (!inX || !inY) b.scrollTo(Math.max(0, r.x + r.w / 2 - b.clientWidth / 2), Math.max(0, r.y - 60));
  }
}

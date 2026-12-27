// The window's side of the file previews (T-0300, T-0689): asks main for one file's preview at a time, keeps the answer
// until the file changes, and draws its text. The Files tab's tiles (ui/files.ts) and the result cards
// (ui/resultPreview.ts) each have a feed, whose pictures differ in size.
import { jsonLinesHtml, yamlLinesHtml } from '../../shared/codeView';
import { PreviewStore, previewHow, thumbName, type Preview } from '../../shared/filePreview';
import { viewKind } from '../../shared/fileView';
import { call, esc } from './core';

export class PreviewFeed {
  private readonly store = new PreviewStore();
  /** Pictures wait their turn, the newest file on screen last. */
  private queue: string[] = [];
  private drawing = false;
  /** The kept pictures that failed and were asked for again: a second failure is "no preview", not another ask. */
  private readonly reasked = new Set<string>();

  /** `changed`: a file's answer came and is not what was shown; draw what shows it again. */
  constructor(private readonly place: 'tile' | 'card', private readonly changed: (p: string) => void) {}

  get(p: string) { return this.store.get(p); }
  wants(p: string) { return this.store.wants(p); }
  loading(p: string) { return this.store.loading(p); }
  /** What is held still shows; it is asked about once more, and `changed` is called only if the file changed. */
  stale(p?: string) { this.store.stale(p); }

  ask(p: string) {
    if (!this.store.wants(p) || this.queue.includes(p)) return;
    const how = previewHow(p);
    if (how === 'text' || how === 'table') { void this.read(p); return; }
    this.queue.push(p);
    void this.draw();
  }

  /** The file left the screen before its picture's turn came: it is not made. */
  leave(p: string) { this.queue = this.queue.filter((x) => x !== p); }

  /** A picture did not load: its kept file is gone (pruned, or the folder was emptied), so it is asked for again. */
  failed(p: string) {
    const had = this.store.get(p);
    if (had?.state !== 'ok' || (had.how !== 'image' && had.how !== 'page')) return;
    // The file itself did not load as a picture: asking again would only fail again.
    const lost = thumbName(had.url) !== null && !this.reasked.has(had.url);
    if (lost) { this.reasked.add(had.url); this.store.drop(p); } else this.store.set(p, { state: 'na', size: had.size });
    this.changed(p);
    if (lost) this.ask(p);
  }

  private async draw() {
    if (this.drawing) return;
    this.drawing = true;
    for (let p = this.queue.shift(); p !== undefined; p = this.queue.shift()) await this.read(p);
    this.drawing = false;
  }

  private async read(p: string) {
    this.store.begin(p);
    const v = await call<Preview>('files:preview', p, this.place).catch(() => null);
    if (this.store.set(p, v ?? { state: 'na', size: null })) this.changed(p);
  }
}

/**
 * Text as its first lines (a Markdown heading stands out), a table as its first rows under its header, all of it
 * escaped. With `p`, a YAML or JSON file is coloured as the file viewer colours it.
 */
export function previewTextHtml(v: Extract<Preview, { how: 'text' | 'table' }>, lines: number, rows: number, p?: string) {
  if (v.how === 'table') return `<table class="mt">${v.rows.slice(0, rows).map((r, i) => `<tr>${r.map((c) => (i ? `<td>${esc(c)}</td>` : `<th>${esc(c)}</th>`)).join('')}</tr>`).join('')}</table>`;
  const got = v.lines.slice(0, lines);
  const kind = p === undefined ? null : viewKind(p);
  const html = kind === 'yaml' ? yamlLinesHtml(got, 0, got.length).html
    : kind === 'json' ? jsonLinesHtml(got, 0, got.length)
      : got.map((l) => (l.startsWith('#') ? `<b>${esc(l)}</b>` : esc(l))).join('\n');
  return `<pre class="ftx">${html}</pre>`;
}

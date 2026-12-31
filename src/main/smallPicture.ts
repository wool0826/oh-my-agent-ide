import { WebContentsView, session, type WebContents } from 'electron';
import { SHOT_SCHEME } from '../shared/shots';

/**
 * Makes a picture small away from the main process (T-0878): decoding a large one there held the whole app up for about
 * a tenth of a second. A hidden sandboxed page of the app's own does it, in a session of its own whose one source is the
 * picture handed over here: no file, no network, no preload. It is kept for the pictures that follow and closed when
 * none came for a while. It has no window, so it never keeps an app open whose windows are closed.
 */
const IDLE_MS = 30_000, WAIT_MS = 15_000;
const HOST = `${SHOT_SCHEME}://small`;

/** The pictures being made, by number: what the page may load. */
const sources = new Map<string, Buffer>();
let count = 0;
interface Page { view: WebContentsView; wc: WebContents; ready: Promise<void> }
let page: Page | null = null;
let closing: NodeJS.Timeout | undefined;

function openPage(): Page {
  const s = session.fromPartition('oma-small');
  if (!s.protocol.isProtocolHandled(SHOT_SCHEME)) {
    s.setPermissionRequestHandler((_wc, _perm, done) => done(false));
    s.setPermissionCheckHandler(() => false);
    s.webRequest.onBeforeRequest((d, done) => done({ cancel: !d.url.startsWith(`${HOST}/`) }));
    s.protocol.handle(SHOT_SCHEME, (req) => {
      const name = new URL(req.url).pathname.slice(1);
      if (name === 'page') return new Response('<!doctype html>', { headers: { 'content-type': 'text/html', 'content-security-policy': `default-src 'none'; img-src ${HOST}` } });
      const b = sources.get(name);
      return b ? new Response(new Uint8Array(b.buffer as ArrayBuffer, b.byteOffset, b.byteLength), { headers: { 'cache-control': 'no-store' } }) : new Response(null, { status: 404 });
    });
  }
  const view = new WebContentsView({ webPreferences: { session: s, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  const wc = view.webContents;
  const p: Page = { view, wc, ready: wc.loadURL(`${HOST}/page`) };
  // It ran out of memory, or never opened: the next picture gets a new one.
  wc.on('render-process-gone', () => close(p));
  p.ready.catch(() => close(p));
  return p;
}

function close(p: Page) {
  if (page === p) page = null;
  if (!p.wc.isDestroyed()) p.wc.close();
}

const script = (name: string, max: number) => `(async () => {
  const img = new Image();
  // Not decode(): it waits for a frame, and a page with no window draws none.
  await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error('not a picture')); img.src = '/${name}'; });
  const w = Math.min(img.naturalWidth, ${max}), h = Math.max(1, Math.round(img.naturalHeight * w / img.naturalWidth));
  const c = new OffscreenCanvas(w, h), g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, w, h);
  img.src = '';
  return new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
})()`;

/** The page went away under a picture: another one made at once took too long or too much memory. */
class Gone extends Error { constructor() { super('the page is gone'); } }

/** The picture as a PNG at most `max` wide; it fails when it cannot be read as one. */
export async function smallPicture(source: Buffer, max: number): Promise<Buffer | null> {
  try { return await make(source, max); } catch (e) {
    // Once more in a new page, as this picture may not be the one at fault.
    if (e instanceof Gone) return make(source, max);
    throw e;
  }
}

async function make(source: Buffer, max: number): Promise<Buffer | null> {
  clearTimeout(closing);
  const mine = (page ??= openPage());
  const name = String(++count);
  sources.set(name, source);
  let late: NodeJS.Timeout | undefined;
  let gone = () => {};
  try {
    const png = await Promise.race([
      mine.ready.then(() => mine.wc.executeJavaScript(script(name, max)) as Promise<Uint8Array>),
      // A page that is gone answers nothing: its end is an answer too.
      new Promise<never>((_, no) => {
        gone = () => no(new Gone());
        mine.wc.once('destroyed', gone);
        late = setTimeout(() => { no(new Error('the picture took too long')); close(mine); }, WAIT_MS);
      }),
    ]);
    return png.length ? Buffer.from(png) : null;
  } finally {
    clearTimeout(late);
    mine.wc.off('destroyed', gone);
    sources.delete(name);
    if (!sources.size) closing = setTimeout(() => { if (page) close(page); }, IDLE_MS);
  }
}

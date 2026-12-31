// The text of a piece of HTML, walked without a DOM: what turns names in it into chips (shared/taskRefs.ts,
// shared/workerRefs.ts) changes the words and leaves the tags alone.

/** Elements whose text is never linked: code, links and controls (a chip in them would be a control in a control). */
export const NO_LINK: ReadonlySet<string> = new Set(['code', 'pre', 'a', 'button', 'textarea', 'select', 'option', 'kbd', 'script', 'style', 'svg']);
/** Elements with no end tag. */
const VOID = new Set(['br', 'hr', 'img', 'input', 'wbr', 'col', 'area', 'base', 'link', 'meta', 'source', 'track', 'embed', 'param']);

/**
 * What opens right before a name, and what stands right behind it: closing marks and a Korean particle (at most 5
 * letters). At most 4 marks each, so the piece stays short and a long row of marks costs nothing.
 */
const OPENS = /(?:[([{<「『“‘"']|&lt;|&quot;|&#39;){0,4}/.source;
const CLOSES = /(?:[)\]}>」』”’"'.,:;!?…]|&gt;|&quot;|&#39;){0,4}/.source;
const BEHIND = `${CLOSES}[가-힣]{0,5}${CLOSES}`;

/**
 * Escaped text with each `name` in it given to `chip`; one `chip` answers null for stays text. With `keep`, a chip and
 * the marks and particle around it are one piece (`ref-k`, styles/runcard.css) that a line break does not part (T-0851).
 */
export function chipNames(text: string, name: RegExp, chip: (id: string) => string | null, keep: boolean): string {
  if (!keep) return text.replace(name, (id) => chip(id) ?? id);
  return text.replace(new RegExp(`(${OPENS})(${name.source})(${BEHIND})`, 'g'), (all, open: string, id: string, behind: string) => {
    const c = chip(id);
    return c === null ? all : open || behind ? `<span class="ref-k">${open}${c}${behind}</span>` : c;
  });
}

/**
 * HTML with each run of its text given to `fn`, but not the text inside an element named in `skip` or one marked
 * `data-tref` (a chip), so a second pass changes nothing.
 */
export function mapHtmlText(html: string, skip: ReadonlySet<string>, fn: (text: string) => string): string {
  // The open elements by name, each with whether its text is skipped. An end tag closes up to its own element, so an
  // element left open (an `li` with no end) does not shift what is skipped.
  const stack: { name: string; skip: boolean }[] = [];
  let off = 0;
  return html.replace(/(<[^>]*>)|([^<]+)/g, (all, tag: string | undefined, text: string | undefined) => {
    if (tag) {
      const m = /^<(\/?)([a-zA-Z][\w-]*)/.exec(tag);
      if (!m) return all;
      const name = m[2].toLowerCase();
      if (VOID.has(name)) return all;
      if (m[1]) {
        const at = stack.map((x) => x.name).lastIndexOf(name);
        if (at >= 0) for (const x of stack.splice(at)) if (x.skip) off--;
      } else if (!tag.endsWith('/>')) {
        const s = skip.has(name) || /\sdata-tref[\s=>]/.test(tag);
        stack.push({ name, skip: s });
        if (s) off++;
      }
      return all;
    }
    return off > 0 || !text ? all : fn(text);
  });
}

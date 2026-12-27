// A list whose items each start with a bold title, laid out as titles beside their texts (T-0688). The markup stays
// the list it was, with a class and the mark after each title in a span: the stylesheet lays it out where there is
// room (styles/titledList.css), so a narrow window shows the plain list and a copy gives the same text.

/** A bold text longer than this is a sentence, not a title. */
export const TITLE_MAX = 40;

const words = (html: string) => html.replace(/<[^>]*>/g, '').replace(/&[#\w]+;/g, '.').trim();
const mark = (s: string) => `<span class="tl-c">${s}</span>`;

/** An item as title and text: "<b>Title:</b> text", or with the colon, a dash or a line break after the bold. Null for another item. */
function titledItem(html: string): string | null {
  const m = /^\s*<b>((?:(?!<\/?b[\s>]).)*)<\/b>([\s\S]*)$/.exec(html);
  if (!m) return null;
  const [, title, rest] = m;
  const colon = /^(.*?)(\s*[:：])((?:<\/\w+>)*)\s*$/.exec(title);
  const [sep, sign, br] = /^(\s*[:：]|\s+[—–-](?=\s))?\s*(<br>)?\s*/.exec(rest)!;
  if (!colon && !sign && !br) return null;
  const name = words(colon ? colon[1] : title);
  const text = rest.slice(sep.length);
  if (!name || name.length > TITLE_MAX || !words(text)) return null;
  return `<b class="tl-t">${colon ? `${colon[1]}${mark(colon[2])}${colon[3]}` : title}</b>${sep && mark(sep)}${text}`;
}

/**
 * Agent HTML (shared/markdown.ts) with its titled lists marked: a list at the top level, of two items or more, whose
 * items all start with a bold title. Lists in lists, in quotes and of other items stay as they are.
 */
export function titledLists(html: string): string {
  if (!/<li>\s*<b>/.test(html)) return html;
  const tags = /<(\/?)(ul|ol|li|blockquote)\b[^>]*>/g;
  const stack: string[] = [];
  let out = '';
  let from = 0;
  // The top-level list being read: its start tag, where its items start, and its items.
  let list: { tag: string; at: number; items: string[] } | null = null;
  let li = 0;
  for (let m; (m = tags.exec(html)); ) {
    const [tag, end, name] = m;
    if (!end) {
      if (!stack.length && name !== 'li' && name !== 'blockquote') list = { tag, at: m.index, items: [] };
      if (stack.length === 1 && name === 'li') li = tags.lastIndex;
      stack.push(name);
      continue;
    }
    stack.length = Math.max(0, stack.lastIndexOf(name));
    if (!list) continue;
    if (stack.length === 1 && name === 'li') list.items.push(html.slice(li, m.index));
    if (stack.length) continue;
    const items = list.items.map(titledItem);
    if (items.length > 1 && items.every((x) => x !== null)) {
      out += `${html.slice(from, list.at)}${list.tag.replace(/^<\w+/, '$& class="tl"')}${items.map((x) => `<li>${x}</li>`).join('')}${tag}`;
      from = tags.lastIndex;
    }
    list = null;
  }
  return out + html.slice(from);
}

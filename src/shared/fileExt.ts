/** The extension of a path's file name, lower case, without its dot ("" when it has none). */
export function fileExt(p: string): string {
  const name = p.trim().split(/[\\/]/).pop() ?? '';
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

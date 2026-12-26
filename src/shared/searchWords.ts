/**
 * The words a memory search looks for (a line matches when it holds any of them): what is typed, in lower case, cut at
 * spaces and punctuation, without single characters. The window marks the same words in the lines it shows.
 */
export function searchWords(q: string): string[] {
  return q.toLowerCase().split(/[\s,.;:!?()"'`[\]{}]+/).filter((x) => x.length >= 2);
}

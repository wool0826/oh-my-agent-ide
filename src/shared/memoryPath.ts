/**
 * Which paths the window may read or write in the memory folder (T-0322): a markdown file below it, never one
 * outside it (`..`, an absolute path) and never inside a `.git` folder, whose hooks the next commit would run.
 */
export function memoryPathOk(rel: string): boolean {
  if (typeof rel !== 'string' || !rel.trim()) return false;
  // A colon is a drive or, on Windows, a hidden stream of the file.
  if (/^[\\/]/.test(rel) || rel.includes(':')) return false;
  // Windows drops a name's trailing dots and spaces: `.git.` is `.git`, and `... ` is `..`.
  const parts = rel.split(/[\\/]+/).map((p) => p.replace(/[. ]+$/, '').toLowerCase());
  if (parts.some((p) => p === '' || p === '.git')) return false;
  return /\.md$/i.test(rel);
}

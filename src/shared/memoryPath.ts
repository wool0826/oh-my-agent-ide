/**
 * Which paths the window may read or write in the memory folder (T-0322): a markdown file below it, never one
 * outside it (`..`, an absolute path) and never inside a `.git` folder, whose hooks the next commit would run.
 */
export function memoryPathOk(rel: string): boolean {
  if (typeof rel !== 'string' || !rel.trim()) return false;
  if (/^[\\/]/.test(rel) || /^[a-z]:/i.test(rel)) return false;
  const parts = rel.split(/[\\/]+/);
  if (parts.some((p) => p === '..' || p.toLowerCase() === '.git')) return false;
  return /\.md$/i.test(rel);
}

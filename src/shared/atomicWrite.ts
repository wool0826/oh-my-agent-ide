// Writing a file whole through a temp file and a rename (main/util.ts writeJsonAtomic). On Windows an antivirus scan,
// the search indexer or OneDrive holds a file just written for a moment, and the rename onto it fails with one of
// these codes; a short wait and another try gets through.

/** The waits in ms between tries of a rename that failed for a file held open; then the error stands. */
export const RENAME_WAITS = [15, 40, 100, 250] as const;

/** Whether a rename that failed with this error code is worth another try. */
export function renameRetryable(code: unknown): boolean {
  return code === 'EPERM' || code === 'EBUSY' || code === 'EACCES';
}

/**
 * Runs `rename` until it gets through: another try after each wait in `waits` while it fails with an error
 * renameRetryable takes; any other error, or the last one, is thrown.
 */
export function renameWithRetry(rename: () => void, sleep: (ms: number) => void, waits: readonly number[] = RENAME_WAITS) {
  for (let i = 0; ; i++) {
    try {
      rename();
      return;
    } catch (e) {
      if (i >= waits.length || !renameRetryable((e as NodeJS.ErrnoException).code)) throw e;
      sleep(waits[i]);
    }
  }
}

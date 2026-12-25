// Reading a saved file at the start (main/stateFiles.ts readKept). Only a file that does not exist is a first run. One
// that is there but cannot be read (a backup or security program holds it open, its rights are wrong) is read again
// after short waits; when that does not help the error stands, so nothing takes the file for empty and writes over it.

/** The waits in ms between tries of a read while the app starts: a scan or a backup of the file is over by then. */
export const START_WAITS = [50, 100, 250, 500, 1000, 1500] as const;
/** The same while the app runs, where a wait holds up the window. */
export const READ_WAITS = [15, 40, 100, 250] as const;

/** What `read` gives, or null when the file does not exist. Any other error is thrown after the last wait. */
export function readWithRetry(read: () => string, sleep: (ms: number) => void, waits: readonly number[] = READ_WAITS): string | null {
  for (let i = 0; ; i++) {
    try {
      return read();
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      if (i >= waits.length) throw e;
      sleep(waits[i]);
    }
  }
}

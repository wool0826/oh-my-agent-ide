// A helper model call has a limit, and ends with what asked for it (T-0604): what waits for its answer goes on without it.

/** How long something the user waits for (a question card) waits for a helper model. */
export const HELPER_TIMEOUT_MS = 20_000;

/**
 * Runs `run`, for at most `ms` and only until `signal` aborts; then null, whatever `run` does afterwards. `run` gets
 * the controller that is aborted at that moment, to end its process with.
 */
export async function withLimit<T>(ms: number, signal: AbortSignal | undefined, run: (abort: AbortController) => Promise<T>): Promise<T | null> {
  if (signal?.aborted) return null;
  const abort = new AbortController();
  const stop = () => abort.abort();
  const timer = setTimeout(stop, ms);
  signal?.addEventListener('abort', stop, { once: true });
  try {
    // The wait itself ends too: a process that hangs need not answer the abort.
    return await Promise.race([run(abort), new Promise<null>((r) => abort.signal.addEventListener('abort', () => r(null), { once: true }))]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
}

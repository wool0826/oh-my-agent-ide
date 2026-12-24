// Which module answers a control's action (T-0587). The window's actions are split by view (src/renderer/actions/);
// each module's handler takes the actions it knows and passes on the rest.

/**
 * A view's handler: it does action `a`, or calls `pass` when the action is not its own. It must say so before its
 * first await, so the next handler is asked in the same step: a control's action starts while its event is still
 * being handled (preventDefault, the focus).
 */
export type Handler<El, Ev> = (a: string, el: El, e: Ev, pass: () => void) => Promise<void>;

/**
 * Hands action `a` to the first handler that does not pass it on, and gives back that handler's work; null when no
 * handler knows the action. The handlers are asked in order, in this call.
 */
export function handOver<El, Ev>(handlers: readonly Handler<El, Ev>[], a: string, el: El, e: Ev): Promise<void> | null {
  for (const h of handlers) {
    let passed = false;
    const work = h(a, el, e, () => { passed = true; });
    if (!passed) return work;
  }
  return null;
}

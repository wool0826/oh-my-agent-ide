// Loaded into the app's main process for the screen comparison (test/e2e/visual.e2e.mjs) with NODE_OPTIONS=--require:
// a clock that almost stands still. Date starts at OMA_E2E_CLOCK and moves a millisecond per real second, so the
// times the app gives tasks and messages read the same on every run. Timers do not use Date and keep real time.
const start = Date.parse(process.env.OMA_E2E_CLOCK ?? '');
if (!Number.isNaN(start)) {
  const Real = Date;
  const began = Real.now();
  const now = () => start + Math.floor((Real.now() - began) / 1000);
  class FixedDate extends Real {
    constructor(...a) { if (a.length) super(...a); else super(now()); }
    static now() { return now(); }
  }
  globalThis.Date = FixedDate;
}

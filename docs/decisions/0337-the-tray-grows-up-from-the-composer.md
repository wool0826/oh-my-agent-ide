337. **The tray grows up from the composer when a card comes, and folds down with its last card before it empties; under reduced motion it changes at once** (T-0254, the animation the user asked for).
   - `.dtray` is a grid whose single row goes from `0fr` to `1fr` with `--dur-slow` and `--ease-standard`. The composer sits at the bottom, so the tray rises from it.
   - The phases (`closed`/`open`/`closing`) are `trayPhase` in `src/shared/decisionTray.ts`. `ui/tray.ts` draws them:
     - It keeps the last cards while the tray folds, and makes it `inert`.
     - It empties the tray and sets `hidden` on the end of the rows' transition. A 1s timer covers a fold that never runs, for example in a hidden view.
     - A card that comes while the tray folds opens it again.
   - The inner box clips with `overflow: clip`, not `hidden`. A box with `overflow: hidden` can scroll, and a field typed into inside it kept its caret at the start.
   - The composer's ResizeObserver already keeps the thread at its end while the composer grows, so the tray needs no scroll code of its own.
   - Rejected: animating `height` or `max-height`, which needs a measured height and jumps at the end.

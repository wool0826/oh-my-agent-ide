# T-0561: Extensible mascot states (dangle, jump, fall, land)

1. **One state table in `src/shared/mascot.ts` drives the format.**
   - `STATE_INFO` names every state with its traits: `once` (plays once), `alt` (fallbacks), `lead` (a state played
     before it), `dim`, `air` (may leave the ground in every frame), `arc` (may lift in code). `MASCOT_STATES`,
     `ONCE_STATES` and the checks are derived from it, so a new state is one line plus its art.
   - Rejected: the separate lists of states, one-shots and fallbacks, which had to be kept in step by hand.
2. **A state the app does not know is a warning and is skipped; the pack still loads.**
   - A pack made for a newer app keeps working in an older one. Before, an unknown state refused the whole pack.
3. **A cheer starts with the pack's `jump` when it has one, then plays its cheer.**
   - User decision: the jump on a cheer, not while wandering. `cheer.lead = 'jump'`; the jump is skipped when the
     cheer itself falls back to `poke`, so a pack without a cheer does not jump into a poke.
   - A cheer asked for during another one-shot waits in a queue, its jump first; a second ask while it waits is
     dropped.
   - The jump is drawn side view and there are no turn frames, so the switch from the front view and back is a cut,
     the same as idle into walk. It faces the way the mascot faces now. A front-view jump is left to a later task.
4. **`arc` (jump only) lifts the sprite in code on top of its frames.**
   - User decision: high, sprite plus arc. A parabola from frame `from` to frame `to`, at most `height` 1x px,
     drawn on the view's `translate` so it does not fight the img's frame steps or the element's position.
   - Not shown with reduced motion or a hidden page; one-shots are not played then anyway.
5. **While held, the pack's `dangle` plays inside the swing, at `1 + min(1.5, |vx| / 400)` of its pace.**
   - User decision. `vx` is the pointer speed the pendulum already reads, so it needs no new sampling. Without a
     dangle the idle frame swings as before.
   - Let go, the rate goes back to 1.
6. **Fall shows `fall`, else `dangle`, else `idle`, moved by the same gravity; land plays `land`, else the squash.**
   - User decision: support both now, art later. `fall` is the one state the frame check lets float in every frame.
   - Grabbing the mascot drops a one-shot playing or waiting; no one-shot starts while held or falling.
7. **The element carries its shown state in `data-state`; `oma-mascot-cheer` starts a cheer for e2e.**
   - E2e checks the state, the frames' `playbackRate` and the arc without reading internals. The event sits next to
     the existing `oma-mascot-walk` hook.
8. **Display sizes are 42⅔ / 85⅓ / 128 px, and the frame's width on screen is not rounded.**
   - Follows T-0554 (PR #531, closed unmerged): a third, two thirds and all of the 128 px frame, so a 3 px cell is a
     whole 1, 2 or 3 px. A rounded width drifts against the sheet's real width and shows a slice of the next frame.
     Positions are still rounded in `at()`.
9. **The built-in pack and its art are unchanged.**
   - User decision: this PR carries the format only. Tests and docs use plain box sheets; character packs are
     imported as external packs.

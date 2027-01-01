# T-0900: The resource chip is fitted with the strip

The resource chip sometimes stayed out of the top strip after the left sidebar was folded, though there was room. The choices
below were not the user's.

1. **The chip has no check of its own: the strip's fit (`viewTips`) ends with it.**
   - Cause: while the view tabs slide left, the strip holds the room they leave for 300 ms (T-0470). Giving it back changes the
     size of nothing. `viewTips` was called then, but the chip's own size watcher saw nothing, so it stayed cut until the next
     reading (up to 15 s). It was back in time only when the sidebar's column was still moving after the room was given back.
   - `ui/resources.ts` gives `fitChip` to `onStripFit` of `ui/sidebar.ts`; the chip's own watcher only hides it in place for the
     frame before a fit, and no longer repeats the list of what gives or takes room.
   - Rejected: a call to `fitChip` where the room is given back (a second list to keep the same as the first), a longer wait or a
     check at intervals.
   - Dragging the sidebar's border, resizing the window and changing views change a size the strip watches, and were right before.
2. **The flow of the chip on a Mac's strip (T-0446) asks for reduced motion itself.**
   - It only took the CSS transitions away, so the 300 ms of held room stayed. It passed while the window still counted as being
     resized (200 ms), when no room is held, and failed on a busy PC. Its check, 3 frames, is the same.

# T-0446: The resource chip on macOS

1. **A chip without room leaves the top strip instead of being hidden in place.**
   - Chosen: `.reschip.cut` is `display: none` (was `visibility: hidden`). Hidden in place, the chip kept the room the
     strip had given it, a blank up to its whole width: the empty space reported on macOS.
   - How: whether it fits is checked with the cut taken off and put back in one go, so nothing in between is painted.
     The check runs in the next frame after the strip, anything on it or the left sidebar changes size (folded into
     its rail or resized, with or without its transition), and on each reading. A cut chip has no size of its own to
     watch. In the frame before that check, a chip the strip just made too narrow is hidden in place, so it is never
     painted clipped.
   - Kept: it still gives way first (T-0396) and shows only whole (T-0407).
   - Rejected: the sidebar's `transitionend` (none comes when transitions are off: reduced motion, the screen
     pictures); keeping it at zero width (the strip's gap stays, and its room can no longer be read); a narrower chip.

2. **The chip's width is measured again whenever its font changes.**
   - Chosen: the chip keeps the font family, size and weight it was measured in, with the screen's scale (zoom, another
     display), as `chipFontKey`, and a change measures it again.
   - Why, in the app: measured once, a larger text size or a wider font left the figures wider than the chip. The
     next reading cut it, and it stayed cut until the app restarted, at any window width.
   - Why on macOS: the first reading (ps, vm_stat) is ready in milliseconds, so the window can draw the chip from
     `res:history` before its first state applies the UI font and text size. Only a font load after that measured it
     again. On Windows, PowerShell's first table takes about a second, so the chip is first drawn after the state.
   - Rejected: measuring on every reading (layout work every 5 to 15 s for nothing).

3. **The macOS readings stay as they are.**
   - vm_stat, the pressure sysctl and ps parse as before. Unit tests now also cover an Intel Mac's 4 KB pages and a
     vm_stat without the purgeable and file-backed lines.
   - A reading that never comes leaves the chip `hidden`, out of the strip, with no blank.
   - Not checked on a Mac: the e2e flow runs the Mac's strip (the traffic lights' box) and a Mac's vm_stat on any
     system. In fake mode, the chip flows had passed on CI's macOS runner (run 50107516247).

267. **Away from the traffic lights the sidebar's button is centred over the rail's icons** (T-0170, follows 266; replaced by 326).
    - On Windows and Linux `#side-toggle` gets `margin-left: --toggle-shift`, `(--panel-inset + --rail-w - --control-lg) / 2 - --strip-start` (6px at the usual sizes), so its centre is the rail's at any zoom; the view tabs' margin subtracts the same shift and stay on the main column's line. Open, the button lines up with the sidebar rows' icons too.
    - macOS is left as is: there the button sits after the traffic lights, not over the rail.
    - Rejected: moving `--strip-start` (it also places Settings' back button and the strip checks), and a fixed 18px.

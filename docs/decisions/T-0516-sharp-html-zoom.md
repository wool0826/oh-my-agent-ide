# T-0516: Sharp HTML zoom in the file viewer

1. **An HTML page's frame takes CSS `zoom`, like Markdown, instead of `transform: scale` (follows T-0506).**
   - Chromium carries the frame element's zoom into the sandboxed page: it gets that scale as its `devicePixelRatio`
     (0.75 at 50% on a 1.5 screen) and lays itself out at the panel's width over the zoom, so it is drawn at the size it
     shows. A scaled frame kept the screen's scale and showed its bitmap resized.
   - Fallback B (zoom injected into the page through the frame's URL, reloading on each step) was not needed; it would
     also have rerun the page's scripts and could be overridden by the page's own styles.
2. **The e2e check compares each level with the same text drawn unzoomed at that size, with the window at the
   screen's own scale.**
   - The flow checks the page's scale, width and height at 50%, 80% and 150%, and that the share of solid ink pixels
     is at least 90% of a page whose font is that size at 100%.
   - The test page's emulated scale of 1 is set back to the screen's (size kept): the frame's page is drawn at the screen's scale either
     way. A screenshot of a scaled frame looked as sharp in this build, so the page's own scale is what fails on the
     old CSS; a share of solid pixels against 100% alone was rejected, as smaller text has fewer solid pixels.

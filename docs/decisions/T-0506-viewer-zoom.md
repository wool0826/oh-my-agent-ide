# T-0506: Zoom in the file viewer

1. **An HTML page is zoomed by scaling its frame from outside; the page is not asked to zoom itself.**
   - The frame is laid out at the box's size over the scale and scaled back up (`transform: scale`, origin top left),
     so the page reflows to the panel's width at every level. Its sandbox (`allow-scripts`) and policy are unchanged.
   - Rejected: a zoom style injected into the page (its own styles and scripts could undo it, and the window would
     have to message into the sandbox) and CSS `zoom` on the iframe element (how it reaches a cross-origin frame's
     page is less settled than a transform).
   - Markdown takes the same level as CSS `zoom` on its text: one line of CSS.

2. **Ctrl/Cmd+wheel in a page reaches the window through a one-way bridge; the zoom keys through the main process.**
   - Each page gets a short script before its own (`PAGE_ZOOM_BRIDGE`) that posts only `{ omaZoom: 1 | -1 }`. The
     window reads it only from the viewer's frame (`e.source`) and only in that shape; it sends nothing back.
   - The window catches Ctrl/Cmd with + - 0 before any frame (T-0296). While the pointer or the focus is on the viewer,
     the window tells the main process, which then sends the key to the viewer instead of zooming the app.
   - Wheel steps are at least 120 ms apart: a trackpad pinch sends many small turns.

3. **One level for every file, kept in this window (`oma.fvZoom`), stepped 50–200% like a browser.**
   - Rejected: per file. Simpler, and a level picked to read one report fits the next.
   - In a narrow viewer the controls go into the … menu with the other actions.

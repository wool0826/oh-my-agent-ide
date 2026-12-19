# T-0503: Scripts in the file viewer's HTML pages

1. **An HTML report runs its own inline scripts, sandboxed with `allow-scripts` only (follows T-0502 decision 3).**
   - Mock-ups that build their content in JavaScript showed only their static headings.
   - No same-origin, forms, popups or top navigation. The page keeps an opaque origin and cannot reach the app, its preload or IPC.
   - The CSP adds only `script-src 'unsafe-inline'`, plus `blob:` for images and media. There is still no `connect-src`, no host and no `unsafe-eval`.
   - The 🔒 label now reads "Sandboxed · no network".

2. **The page loads from its own `oma-view://page/…` scheme, not `srcdoc`.**
   - A `srcdoc` document, like a `blob:` or `data:` one, also gets the window's own CSP. That CSP has `script-src 'self'`, so no inline script ran.
   - A page from this scheme gets only the page CSP, sent both as a header and as the meta in front of the page.
   - main serves only files some task reported (the same check as `files:view`), and never caches them. The file's time is in the address, so a changed file loads again.
   - The window's CSP gets `frame-src oma-view:`.
   - Rejected: loosening the window's `script-src`.

3. **No Google Fonts allowlist.**
   - The task says "network still blocked", and a font request would tell an outside host that the report was opened.
   - A page falls back to the system fonts.

4. **A viewer page opens at most one web link in the browser every 3 s.**
   - Electron does not say whether a click or a script moved the frame. Without a limit, a script could keep opening browser tabs.
   - The frame may load only its own page again, `about:blank`, or a `#` link inside the page. Only the window sets a different page address. So a page script cannot swap in another report while the head still shows this file's name.

5. **A viewer page gets no browser permissions.**
   - The window's permission handler allows everything but media by default. An `oma-view:` page now runs scripts, so it is denied everything (`allowPermission`).

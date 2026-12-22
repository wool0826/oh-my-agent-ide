# T-0564: Image files in the file viewer's HTML pages

1. **A viewer page shows image files through its own `oma-view:` scheme, and nothing else is opened to it.**
   - Cause of the broken images: `PAGE_CSP` allowed `img-src data: blob:` only, the page address was the whole path in one encoded part (so `img/a.png` resolved to `oma-view://page/img/a.png`, without the folder), and the scheme served only the HTML page.
   - Chosen: the page address carries the file's folders as its own (`oma-view://page/C%3A/work/T-1/page.html`), `img-src` adds `oma-view:`, and the scheme serves an image file after the checks below. `connect-src`, `form-action`, `base-uri` and the sandbox flags are unchanged (follows T-0503).
   - Rejected: data: URLs built in the main process (big pages, and a script could still not reach more), and `<base>` (base-uri stays 'none').
2. **Only image files (png, jpg/jpeg, gif, webp, svg, avif) under the folder above a reported HTML page's folder are served.**
   - The real path (links and `..` resolved) must lie in that folder for some reported HTML file; the extension is checked on the asked and the real path; at most 40 MB; read only, `nosniff`, a sandboxing CSP for SVG, and no CORS header, so a page's script cannot read the pixels.
   - Why the folder above: reports keep pictures beside them (`img/`) or in a sibling folder (`../shots/`). When that folder is a drive's top or the home (or above it), only the page's own folder; a page lying in the home or a drive's top shows no image files.
   - Rejected: any reported file only (pictures beside a report are rarely reported), and whole worktree or workspace roots (wider than a report needs).
3. **`file:` URLs and Windows paths in src, srcset, href and CSS url() are rewritten to page addresses; Mac paths already are.**
   - Only in the HTML text: an address a page's script builds is not rewritten.
4. **Remote http(s) images stay blocked.**
   - A page runs scripts, and an image address can carry data out. Left to the user.

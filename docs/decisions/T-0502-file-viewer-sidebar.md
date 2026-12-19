# T-0502: In-app Markdown + HTML viewer in the right sidebar

1. **A reported .md or .html file opens in the Files tab's own viewer, in place of the list.**
   - Option B of the T-0499 mock-up (the Dispatcher's pick, the mock-up author's recommendation): read beside the
     chat, the existing `#rz-ins` resize applies, a back button returns to the list.
   - Applies to the Files tab tiles and the FILE links of result cards (`open-file`) while the chat view is shown.
     Off the chat view (a Worker's report in the Worker view) the file still opens in its app: only the chat view's
     sidebar has the Files tab. Rejected: switching the view to Chat on such a click (loses the Worker in view).
   - Images keep the image viewer; every other kind keeps opening in its app. The tile's context menu "Open" keeps
     opening in the app (`open-file-app`), so that path is still one click away.
2. **HTML is shown in an iframe with `sandbox=""` and a `srcdoc` that starts with a policy fetching nothing.**
   - Stricter than the mock-up's `sandbox="allow-scripts"` + `oma-view:` protocol: the task asked for no scripts and
     no network. No script runs, the page has an opaque origin (no `window.ide`, storage or cookies), no forms,
     popups or top navigation; `default-src 'none'` (inline styles and `data:` images only) on top of the app's own
     policy, which a srcdoc frame inherits.
   - The cost: relative CSS, images and scripts next to the file do not load, and find/outline are Markdown-only.
     Rejected for now: the custom protocol (more main-process surface for a first version).
   - main's `will-frame-navigate` stops any sub-frame navigation; an http(s) link opens in the browser.
3. **Markdown is the chat's `md()`, with its headings turned into h1–h3 with ids for the outline.**
   - `shared/fileView.ts` counts heading levels as `md()` draws them (outside fences, quoted too) and rewrites the
     `<b class="mh">` headings; `<br>` in a table cell becomes a line break. `markdown.ts` is unchanged, so the chat
     looks the same.
4. **No max width: the text reflows to the sidebar; the first viewer open widens the sidebar to 560 once.**
   - `viewerWidth` applies only the first time (a per-window flag in localStorage); a width the user drags to later
     is kept. The window's own fit (`fitWidths`) still caps it.
5. **Header: back, name, size · time, outline, find, prev/next among the task's .md/.html files, open in its app,
   show in folder, copy path; under 520px the last three go into a `…` menu.**
   - Container queries on the viewer, as in the mock-up. The outline is a left column at 760px and wider, a menu
     below that.
   - Find marks matches with the CSS Custom Highlight API rather than `<mark>` elements, so the patched panel's text
     (ui/patch.ts) is never changed by hand and nothing needs `data-own`.
6. **Left out of this task: Files tile Markdown rendering (#7), live refresh (#8), sibling-file links and relative
   images (#5).** Not in the task's scope list; each can follow on its own.

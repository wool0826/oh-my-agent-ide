# T-0507: JSON, YAML, diff and text files in the file viewer

1. **JSON is read by a small parser of the viewer's own, not `JSON.parse`, and drawn as a `<details>` tree.**
   - Each value keeps the text it was written with. `JSON.parse` would round a long number (an id such as
     `12345678901234567890`), and it would drop a repeated key.
   - The parser also gives the exact line and column where a file stops being JSON. A file that is not JSON is shown as
     plain text, with that line and column in the notice.
   - Native `<details>` folds with no script and no state of the viewer's own. The panel patch keeps a fold the user
     opened, because the draw never changes the `open` attribute it set first (follows T-0395).
   - The top value is always open. Values from the fourth level down, and any object or array of more than 100 items,
     start folded.
   - Nesting deeper than 200 is shown as text, because the parser recurses.
   - A search that finds a match inside a folded value opens that value.
   - Rejected: pretty-printing the parsed value, which changes numbers, and a JSON library.
2. **YAML is coloured line by line and never parsed.**
   - The app has no YAML library, and the task said not to add a heavy one.
   - The tokenizer colours:
     - keys
     - quoted and plain strings
     - numbers
     - `true`/`false`/`null`/`~`
     - comments
     - anchors, aliases and tags
     - `---`/`...`
     - the text of block scalars (`|`, `>`)
   - A tag is only coloured. Nothing runs.
   - YAML does not fold. The task said "if it stays simple", and folding by indentation was not simple enough, so the
     colours alone were kept.
   - YAML 1.1 words such as `yes`/`no`/`on`/`off` are shown as strings, as in YAML 1.2.
3. **A diff reuses the chat's diff block rows.**
   - A `.diff`/`.patch` file is drawn with `diffRowsHtml`, which was taken out of `diffCodeBody`. It gives each file's
     path as a header row, its hunk headers, and its added and removed lines with numbers and syntax colours.
   - In the viewer, long lines wrap instead of scrolling sideways, as the other kinds do.
   - A text that holds no patch shows as plain text.
4. **Every kind but Markdown and HTML shows only its first 1 MB, with a notice.**
   - Markdown and HTML keep T-0502's rule: a file over 4 MB is not shown at all.
   - For the new kinds, 1 MB keeps the coloured HTML and its patching quick. A log or a data file is still useful from
     its start.
   - A character that the cut splits in two is dropped.
   - A cut JSON file shows as text with only the size notice, because its end being missing is not an error in the file.
5. **The new kinds take the existing `hl-*` syntax classes and tokens.** No token was added.
   - Keys use the function colour.
   - `true`/`false`/`null`, anchors, aliases, tags and `---` use the keyword colour.
6. **`.txt`, `.text` and `.log` are plain text in the viewer. `.out`, `.err`, `.json5` and `.jsonc` still open in
   their app.**
   - `.json5` and `.jsonc` would show as invalid JSON.

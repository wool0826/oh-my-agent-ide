# T-0558: File viewer with large files, Left and Right between files

1. **The panel patch matches unkeyed siblings in linear time.**
   - `matchChildren` (shared/keyedList.ts) took each tag's next unkeyed node with `Array.shift()`, which is linear,
     so a file of 100,000+ spans cost O(n²) on every draw of the right sidebar: a 1 MB YAML froze the window for
     more than 100 s, and a 100 KB one blocked it for 1.5 s on opening and again on every board update.
   - Now an index into each tag's queue. Every patched list gains, not only the viewer.

2. **The viewer's file is put into its article once, and the panel's draws never touch it.**
   - The article is drawn empty with `data-fill`; ui/patch.ts leaves the children of such an element alone. The viewer
     fills it after the draw, and again only when the article is new (another file, or its mtime changed).
   - Why: a Worker's update draws the right sidebar several times a second; parsing and comparing a whole file each
     time was the "whole IDE stutters" the user saw. Idle now costs nothing.
   - Rejected: keeping the HTML in the markup and skipping it by a hash: the panel would still build and parse it.

3. **YAML, diff, text and large JSON are drawn in chunks of lines, coloured only near the screen.**
   - Chunks of up to 100 lines or 12,000 characters (shared/docChunks.ts), 20 to a group. Each chunk starts as its
     plain text (one text node); chunks and groups have `content-visibility: auto`, so the browser styles and lays out
     only what is near the screen, while selecting, copying and find still reach the whole file. A chunk coloured on
     screen goes back to plain text once more than 12 are coloured, the farthest first, never one the selection is in.
   - Groups, because a file of 2,500 chunks cost 75 ms of restyling for every change around the viewer (a board update,
     a drag of the sidebar edge); with groups, 4 ms.
   - Colouring takes at most 12 ms at a time and a new file is put in 384 KB of text at a time; the rest waits for the
     next task, so a dense screen (JSON: 2,000 elements in 200 lines took 50-60 ms to lay out) never blocks at once.
   - A chunk longer than 64,000 characters (a minified file's one line) stays plain text.
   - Rejected: a virtual list that draws only visible lines (find, selection and copy then miss the rest); a worker
     for colouring (the colouring of one chunk takes about a millisecond, the DOM is the cost).

4. **JSON over 256 KB is coloured lines, not a folding tree.**
   - A tree holds every value as elements (a 1 MB JSON is about 150,000), so past 256 KB the file is drawn like YAML,
     with keys, strings, numbers and literals coloured per line, and without folds. Smaller files keep the tree.
   - The large file is not parsed, so it gets no "not valid JSON" notice.

5. **JSON, YAML, diff and text are read up to 8 MB (was 1 MB, T-0507).**
   - Drawn in chunks, a 5 MB file opens and scrolls like a small one, so the first part is cut only past 8 MB. Markdown
     and HTML keep their 4 MB.

6. **A Markdown file over 200 KB has its blocks in groups of 40, each laid out only near the screen.**
   - A 3.5 MB file is 250,000 elements; without groups a board update, a scroll or a drag took 3.5-5 s. The groups
     use `content-visibility: auto`; a smaller file keeps the exact look of its margins.
   - Still parsed and put in at once on opening (about 330 ms at 3.5 MB): its headings, outline and links need the
     whole tree.

7. **Find joins the text, with a line end between blocks.**
   - A match may now cross coloured spans, and a plain chunk and its colours give the same matches. Matches are mapped
     back to text nodes by binary search. `matchRanges` lower-cases the whole text at once unless it holds İ or Σ.
   - The matches are found again once painting's slices are done, not after each slice. Ranges are added to the
     `Highlight` one by one, because spreading 100k of them overflows the stack.
   - A plain chunk where a selection starts or ends is not painted until the selection lets go of it.

8. **Left and Right follow the list the file was opened from, in its order.**
   - From the Files tab, every file of the tab with its search, in its date order with every day open and loaded
     (`filesOrder`, over `fileDays` of T-0563). The keys therefore go on into a folded day or past a "Show more"; the
     user asked for this. The drawn tiles were rejected because a folded day has none.
   - Elsewhere, the open-file links around the clicked one, up to its message, decision or card, read when it is
     clicked. Without such a list, the task's files as before. The prev/next buttons and the counter use the same list.
   - Stops at both ends; a quick run of steps shows the last file asked for (an earlier read that comes back late is
     dropped).
   - Not taken with a modifier (Shift selects text), while composing, in a field or an element whose keys include the
     arrows (tab list, slider, list box, menu, grid…), in anything that scrolls sideways, or when a handler took it.
   - Taken while the focus is in the viewer, or nothing has it and the viewer was pressed last. Opening a file from a
     link puts the focus in the viewer's text, so the keys work at once and Up and Down scroll it.
   - An HTML page in its frame posts `{ omaStep: 1 | -1 }` for an arrow it did not use itself, checked the same way
     inside the page; the window reads only that shape and only from that frame. The sandbox is unchanged.
   - Listed in the shortcuts sheet as a "File viewer" group.

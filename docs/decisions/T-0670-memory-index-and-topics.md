# T-0670: memory as a core, an index and topic files

The user approved the plan: which preferences are always read, that Workers get them too, and the move. These are the
choices behind it and the ones made on the way.

1. **A core file is always read; topic files are opened through an index line.**
   - The core stays in `preferences.md` and `repos/<repo>.md`, so an app from before this still reads and writes valid files.
   - Topics are `preferences/<topic>.md` and `repos/<repo>/<topic>.md`. Rejected: a folder of single-entry files (an index as long as the memory) and only an index with no core (a standing rule fails silently when its file is not opened).
2. **The index is made from the files each time a prompt is built and is never stored.**
   - It cannot differ from the files after a hand edit, Tidy or a pull, and it cannot conflict between two PCs. Rejected: an `index.md`.
   - A file's second line, `> what it holds. When to read it.`, is its line. It has no counts or dates, so one more entry in a file changes no prompt.
3. **Both core files hold 1,500 characters.**
   - The plan said 1,200 for a repository. The rules the user gave for one repository already took 1,215, so the first `always` there would have been refused. The Dispatcher's 5,000 and a Worker's 4,000 in all are as planned.
   - A core over its limit after a hand edit is told by its newest entries, with how many are left out and the file to open.
4. **An entry nobody placed goes by its words, and never to a refusal.**
   - A preference that fits no topic, or is about merging, approval, permissions or deleting, goes to the core; so does what the user said of a repository. A Worker's lesson goes to a topic, unless it forbids what cannot be undone. A full core sends the entry to a topic.
   - Fixed words and no model, so two PCs move the same entry to the same file. `remember` can name a topic, or `always`, itself.
5. **A scope has at most eight topics, the built-in ones counted, and a new one needs its description.**
   - A topic over 4,000 characters is still saved to; the reply and the Memory view's counter say so, and Tidy shortens it.
6. **`recall` opens files; there is no new tool.**
   - One implementation for the Dispatcher and for Workers on Claude Code and Codex, in place of three texts. Records (`tasks/`, `decisions/`) are found by search only.
7. **Helpers with no tools get the core and the topic entries closest to their question.**
   - They cannot open a file, so an index would only cost characters.
8. **A memory change no longer starts a new Dispatcher session.**
   - Changes T-0393, where a hand edit or a pull did. The next message carries what differs from what the session was told; the session's own `remember` and `forget` are left out, as their answers said it. More than 20 lines send the digest once.
   - A topic file that changed is only named ("Changed: …"): the session may have opened it, and its entries are in no prompt.
9. **The move runs once, checks itself, and can be cut off anywhere.**
   - Commit, copies in `data/backups`, topic files, a check that every entry is in a file of its scope, and only then the shorter core files. An entry not found puts everything back.
   - `data/memory-moving.json` is there from the start of the move to its end, with what it moves and keeps, so a move cut off anywhere goes on as it began. It is outside the synced folder: another PC has its own move. A file that is locked stops the move, not the start of the app; it goes on at the next start or sync.
   - A file made by hand whose name no repository would get (`repos/my notes.md`) stays as it is, and the move stops rather than write over a file it does not read as a topic.
   - A file that is there but cannot be read makes a save fail; read as empty, it would be written over.
   - With a remote it waits for the first good sync, as another PC may have moved the files already.
10. **`.moved.md` lists a hash of each moved entry, so an older app on another PC cannot bring them back.**
    - Git merges these files line by line, which can return moved entries to a core. After a sync they are taken out again, but only when a topic file has the entry: the core never loses the only copy. An entry put back by hand on this PC leaves the list.
    - The older app cannot replace or forget an entry in a topic file; what it saves arrives in the core and stays there. An entry forgotten here can come back from its copy, as before this change.
11. **The Memory view keeps its layout.**
    - Topic files are rows like the others: the preferences and their topics first, then the last changed. Grouping the rows by scope would need a mock-up and is not built.

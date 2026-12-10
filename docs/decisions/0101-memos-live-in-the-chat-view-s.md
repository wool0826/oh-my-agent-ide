101. **Memos live in the chat view's right sidebar, and only the shared ones reach an agent.**
    - **Where:** the right sidebar of the chat view has two tabs, Inbox and Memos. The Memory view stays what agents learned; memos are what the user writes for themselves. The Inbox tab carries the count of open decisions, and opening a decision from the left sidebar switches to it.
    - **Shared or not:** a memo is the user's own until they mark it "Share with agents". Shared memos go into the Dispatcher's system prompt (`sharedMemoDigest`, oldest first, capped at 3000 characters), not to Workers: the Dispatcher passes on what a task needs. Nothing a user jots down reaches an agent unasked.
    - **Stored** with the app state (`memos`), not in the memory git repository: they are not synced to the remote and agents cannot edit them.
    - **Delete** asks once on the same button instead of opening a dialog.

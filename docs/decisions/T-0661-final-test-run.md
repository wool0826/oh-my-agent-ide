# T-0661: Final test run

1. **A unit test file that does not end within 120 s is named, ended with what it started, and fails `npm test`.**
   - The merge queue once waited 20 minutes for `npm test` with nothing to say which file hung. The cause is still
     unknown: the hang did not come back. This makes the next one name itself; it does not fix it.
   - 120 s: the slowest file takes about 8 s, so a busy PC does not reach it, and a hang costs two minutes.
   - The runner watches its own child processes (`test/hang.mjs`), counted in ticks so a sleeping PC ends nothing.
     Rejected: `node --test --test-timeout`, which fails the test but keeps waiting for its process; a list of the
     machine's processes, whose ids may have passed to someone else.
2. **A process a test file leaves running is ended when the file ends.**
   - Such a process holds the file's output open, and the runner waits for it even though the file is done.
   - The e2e files keep the plain reporter: they take longer and end their own windows.
3. **A new terminal tab gets the focus as it opens, not when its shell is there.**
   - The shell answers half a second or more later. The focus moved into it then, so a user who had gone on to the chat
     typed the rest of the sentence into the shell (also what failed the one e2e flow of this run).
   - What is typed into the terminal before its shell is there waits and goes to the shell first.
   - A restarted tab does the same. A tab that could not open gives the focus to the tab showing, or back to where it was.

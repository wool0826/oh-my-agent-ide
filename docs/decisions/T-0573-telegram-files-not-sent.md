# T-0573: Telegram says which files were not sent

1. **A message whose files do not all go ends with one line: each file left out by name, with a short reason.**
   - `📎 Not sent: Setup.exe (over 50 MB), gone.png (no such file)`, in the app's language, built by `notSentLine` in
     `src/shared/tgAttach.ts`. It is under a result, a decision card with image refs and a `notify_user` note.
   - Only the file name is shown, never its folder. Five files are named (each name cut at 40 characters) and the
     rest counted (`+3 more`), so the line stays far below Telegram's 4096 characters however many files there are.
   - Rejected: a second message for it (one more ring for a detail), and grouping names by reason (reads as if only
     the last name had the reason).

2. **A file held back because it may hold secrets is counted, not named.**
   - `2 file(s) (may hold secrets)`. A name such as `prod-db-password.txt` or `.env.production` already tells
     something, and the message is stored on Telegram's servers.
   - The same holds when such a file was turned away for another reason first (outside the Workers' folders is
     checked before the name), and in the Dispatcher's line: what the Dispatcher reads it may repeat to the phone. The
     user finds the file in the task's result on the computer.
   - Rejected: naming it without its folder (still gives the name away), and saying nothing (the user would not
     know a file is missing).

3. **Every reason the code knows has its words; which files go is unchanged.**
   - From the plan: not on this computer, outside Worker folders, may hold secrets, empty, over 50 MB (one file or
     the message's total), too many files. New `missing`: the path is gone or is not a file, which was dropped
     without a trace before.
   - New `failed`: a file that could not be read when the files went, was over the cap once read, or whose upload
     Telegram refused or that timed out. The code does not tell these apart at that point, so they share
     "upload failed"; a timed-out upload may have arrived after all (it is never sent twice, T-0492).
   - The message's text has gone by then, so this line goes as a silent reply to it.
   - Nothing is said at the title level or for a card sent again from /inbox: no files are looked at there.
     A decision card drawn again (answered or edited) does not repeat the line.

4. **The Dispatcher gets a line with the full paths, without a turn of its own.**
   - `Telegram: file(s) not sent to the phone with T-0567: C:\…\Setup.exe (over the 50 MB limit)`
     goes to the pending updates with no wake (`store.pushUpdate`), so it is read with the next turn. A result is
     told to the phone just before its news to the Dispatcher, so both are read in the turn the result starts.
   - Told once: a card told again because it changed before it went adds no second line. When the bot is cut
     off during the upload the phone gets nothing more, but the Dispatcher still gets its line.
   - `notify_user` says it in the tool's answer instead, as the Dispatcher is in its turn then.
   - Rejected: waking the Dispatcher for it (a turn spent on a detail), and a chat item (the task forbids new
     screen elements).

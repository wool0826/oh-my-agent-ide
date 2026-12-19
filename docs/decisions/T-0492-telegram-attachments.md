# T-0492: Telegram result and decision messages carry their images and reports

1. **A message's files go after its text, as a quiet reply to it; the text and buttons stay as they were.**
   - Images (PNG/JPG) go as one album (one alone as a photo), each captioned with its file name; any other file
     (HTML, MD, PDF, GIF, WebP) goes as a document, several as one group. The text goes first, so a failed upload
     costs only the files: it is logged, tried once more after a short 429 wait, and never sent again with the text.
   - What goes: a finished task's FILE: lines of this turn (not a failed one's), a decision card's refs that are local
     images (T-0461; a permission's files stay on the desktop), and notify_user's new `files` (T-0486). LINK: lines
     and refs with an address were already buttons and stay so.
   - Only at the summary level: the title level is who and what only. Not again for a card asked for again (/inbox).
   - Rejected: a new switch in Settings (a screen element the request did not ask for); the existing "Receive files"
     is about files from the phone.

2. **Only files in the Workers' folders go, and never one whose name says it holds secrets (shared/tgAttach.ts).**
   - Folders: the IDE home's worktrees and workspaces, and Claude Code's scratchpads under the temp folder (where
     screenshots are saved), each also as its real path. A link is followed before the check, so a file linked from
     a worktree to elsewhere does not go. A path not on this computer's disks is not even looked at.
   - Secret names: env files, private keys and key stores, rc files that keep tokens, credential, secret and password
     files, settings.local.json.

3. **Caps per message: 10 photos, 5 documents, 50 MB together; a photo over Telegram's limits is made smaller.**
   - A photo over 10 MB, or wider and higher than 10000 px together, is made 2560 px on its longer side as JPEG; a
     strip longer than 20:1, or one that does not read as an image, goes as a document. A document over 50 MB (the
     bot upload limit) does not go. What is left out is a line in the log, not in the message.

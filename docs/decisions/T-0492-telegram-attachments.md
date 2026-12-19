# T-0492: Telegram result and decision messages carry their images and reports

1. **A message's files go after its text, as a quiet reply to it; the text and buttons stay as they were.**
   - Images (PNG/JPG) go as one album (one alone as a photo), each captioned with its file name; any other file
     (HTML, MD, PDF, GIF, WebP) goes as a document, several as one group. The text goes first, and the files are then
     queued as a message of their own, so the note before sleep or a decision card can go ahead of a slow upload.
   - A failed upload costs only the files. Only a 429 is tried again, and then only the groups that did not go; any
     other failure (a time-out may have gone after all) is logged and not sent twice.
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
   - Secret names: env files, private keys and key stores, rc files that keep tokens, credential, secret, password,
     auth and token files, settings.local.json, and anything under .git, .ssh, .aws, .gnupg, .claude, .codex and the
     like. The name checked is the one on disk (a trailing dot or space that Windows drops is dropped first).

3. **Caps per message: 10 photos, 5 documents, 50 MB together; a photo over Telegram's limits is made smaller.**
   - A photo over 10 MB, or wider and higher than 10000 px together, is made 2560 px on its longer side as JPEG; a
     strip longer than 20:1, or one that does not read as an image, goes as a document. A document over 50 MB (the
     bot upload limit) does not go; the 50 MB cap is checked again on the bytes really sent. What is left out is a line in the log, not in the message.

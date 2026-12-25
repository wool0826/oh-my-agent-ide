# T-0608: Small fixes: Today summary, voice download, file viewer, export, recap

1. **A Today summary is signed with what the model was asked, not with the tasks as they are when it answers.**
   - The pass works on a copy of the topics (`askedTopics` in `src/shared/today.ts`), so a task that changed while the
     model wrote leaves its topic stale and the view asks again.
   - A summary the Dispatcher edited while the pass ran still stays. It used to be recognised by the live signature;
     now also by its time differing from the note the pass began with.
   - Rejected: dropping the answer when something changed. It would pay for a pass and keep nothing, the unchanged
     tasks' changes included.

2. **The file tiles and the diff cards read a file by its byte-order mark too, not only the viewer.**
   - Same cause, one reader: UTF-16 tiles had no preview and UTF-16 patches showed no files.
   - A file with zero bytes and no mark reads as before, in the viewer and on the tiles.

3. **The dashed folder name is hidden for every home, and may hide a little more than the user's name.**
   - Follows 281. The report named `C--Users-<name>`; a macOS or Linux home (`-Users-<name>`, `-home-<name>`) is the
     same form, so it is hidden too.
   - In a dashed name the next folder also follows a "-", so for the user `kim` the folder of a user `kim-lee` is cut
     to `[hidden]-lee`. Hiding too much was chosen over leaving the name in.

4. **The recap's times are the user's local ones, with no zone written.**
   - It uses `localStamp`, the form the Dispatcher already gets for scheduled tasks. Rejected: keeping UTC and saying
     so, as every other time the Dispatcher reads is local.

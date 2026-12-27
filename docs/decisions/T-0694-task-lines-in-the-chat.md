# T-0694: what the chat's lines say about a task

The user chose on the mock-up (T-0690): finished means merged, 배포 전 where the change is not in use yet, records between
Workers and the app out of the chat, and the Korean name in the left list and the result cards. The choices below are the rest.

1. **The first result is kept beside the last one (`firstSummary`), and shown as what got better.**
   - `summary` stays what it was: the Dispatcher, Telegram and the task detail read it as before.
   - A correction by the Dispatcher changes the first one too, when it is the one corrected.
   - A task finished before this update has only its last summary, so a merge that was handed back still tells the story of the fix. It is not taken from the log: which message was the result would be a guess.
2. **배포 전 is shown only when the app knows it.**
   - A repository: a saved script whose name or command says `deploy` or `배포`, and a merge after the start of its last good run. A merge during a run may not be in it, so the start counts and not the end.
   - A script that has not run well since this update says nothing, and neither does one whose command changed.
   - This app: the PRs on the default branch that the commit of the running build does not have. A build from another branch, or a list GitHub gave in part, is "not known".
   - The merge time is GitHub's (`landedAt`), not the moment the app noticed, which `mergedAt` stays for the summaries that list what is new.
   - Rejected: a setting for the deploy script; one more thing to set up for a word on a line.
3. **Which events the chat leaves out is one list, applied when it draws (`src/shared/chatRecords.ts`).**
   - Left out: context added, questions and answers between the Dispatcher and Workers, a Worker that is stuck or silent, review comments, CI and conflicts handed to a Worker, UI overlap, memory saves, and the Dispatcher's own session (compacted, new, cleared, resumed, stopped).
   - Leaving the merge queue for something to fix (conflict, failed tests, build or checks, changes asked for) is left out once the history shows that a Worker got it, and stays when none did. It always stays for a review nobody gave, a timeout, a merge GitHub refused and a check that could not run.
   - A compaction that failed stays: the user has to do something.
   - The history keeps every line, so what the Dispatcher and Telegram are told does not change, and old chats lose the same lines. A line saved before its reason was kept is told by its words, in either language.
   - Rejected: not saving them, which would change the Dispatcher's history and leave old chats as they are.
4. **A page of the chat that holds only records is passed over, and a search hit on one goes to the nearest line drawn.**
   - Else "earlier" would load nothing to see, and a hit would lead nowhere.
5. **An answer is saved in words beside its sentence (`ChatItem.said`).**
   - The sentence stays as it is for the Dispatcher and Telegram. Lines saved before keep showing it: the card they came from may be gone.
   - An option that is only a letter or a number takes its description along (`B · …`). Questions with the same answer share a line; questions left open come last as 답 없음.
6. **The tasks made from an answer are the ones handed out after it, before the user's next message.**
   - With several answers in a row, the last one the Dispatcher asked for gets them. A Worker's own question links to its task.
   - Nothing else ties a task to a card, and no link is shown when no task followed.
7. **A merge and what starts after it are one line without a box: name, what got better, state, time, and the next task under it.**
   - The task's number, its Worker and the PR number leave the line; the number and the title are in the tooltip, and a press opens the task.
   - How many of a batch are done is counted at the time of the line, and left out when a task of the batch is no longer known.
8. **The name is used in the chat, the left list, the result cards and the inbox; the board, Today and the task detail keep the title.**
   - The title is the tooltip wherever the name differs. The search finds both.
   - A line that names something other than the task's present title (an old title, a message) keeps its words.

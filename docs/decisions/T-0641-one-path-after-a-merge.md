# T-0641: One path after a merge

1. **What follows a merge is one function, `onTaskMerged` in `src/main/taskMerged.ts`.**
   - Called for a merged PR (`settle`), a local-only branch the merge queue merged, the same found after a restart, and a
     merge by hand found on the default branch. It tells the chat, the Workers' logs, the Dispatcher, the desktop and
     the phone, fires "on merge" automations, starts what waited and sends the overlap message.
   - The words, the event and whether a merge is news are pure rules in `src/shared/taskMerged.ts`. A PR closed without
     a merge uses the same `tellSettled`.
   - Rejected: a second function for local merges that calls the same helpers, which is how the two drifted apart.
2. **The record on the task is what makes a merge told once; it and the news go to disk in one write.**
   - `prState` or `mergeCommit` changes, the news is told and the state is saved, all in one tick. An app stopped before
     the write finds the merge again and tells then; one stopped after it knows.
   - Rejected: a separate "told" mark on the task, a second truth beside the record.
3. **One PR or one commit is one merge, whatever number of tasks it settles.**
   - A PR is told unless a task on it was seen merged before. So a PR that was closed, opened again and then merged now
     gives its merge notice, which its closing used to swallow; automations fire once per PR.
   - Two tasks on one local branch give one notice, which names both; a task recorded later with the same commit gives none.
   - Work recorded on a PR after its merge was told still sends its own overlap message, as before.
4. **Local merges found afterwards are news only from the first start of this version on (`mergeNewsFrom` in the state).**
   - A merge by hand, or one the queue was cut in, made before that time is recorded without any news; what waits for it
     starts as before. The time is saved at that start, and set anew when a backup's state took over, since what was told
     after the backup is lost.
   - git keeps no time for a fast-forward: the tip's commit time counts, and for a merge commit by hand too, as its
     record does already. A branch finished before the update and merged so after it stays quiet, rather than old
     merges being told.
   - Rejected: marking every finished task at the update, which would write to all of them and miss a merge found later.
5. **The after-merge script stays with merges the queue made itself (follows T-0580).**
   - Not for one by hand or one found after a restart. The task aligned the notice, the automations and the overlap
     message only.
6. **Local merges have their own short texts, without "PR", "push" or "branch cleaned up".**
   - Nothing cleans up a local branch, and there is no PR. The automation is told the branch and the commit.
   - The trigger's label in the window stays "PR merged": no screen element was to change.
7. **`mayQueue` in `shared/prMerge.ts` is the check for joining the queue on the user's word.**
   - Used by "Merge N", the put-back button and the queue itself. A local branch merged already or being worked on is
     refused at once with its reason; before, it entered the queue and left it again.
   - `request_merge` keeps `mergeRefusal`: a Worker asks during its own turn and before the checks pass, so its rule is
     another one.
8. **Why a merge left the queue, and what its Worker is sent, are `leftDetail` and `handBackBody`.**
   - The conflict text is one function for a PR and a local branch. The Korean chat line no longer says "PR" for a branch.
9. **`baseRef` and its full form `baseRefFull` in `shared/localRepo.ts` replace the copies.**
   - The full ref is kept where it was used: no tag or branch of the same name can stand in for it.

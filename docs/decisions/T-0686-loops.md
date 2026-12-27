# T-0686: loops, work repeated in rounds

The user decided (T-0679): the loop's place is the left sidebar, limits have no default, rounds go on past picks that
wait for the user, and a task that fails twice stops the loop once its round is over. These are the choices made on the
way. The sidebar card and the start card come with the next task.

1. **A loop is an automation set off by its own rounds.**
   - It is saved in the same list (`LoopAuto`, trigger `round`) and its steps go out the way an automation's message does. The list of automations the user edits leaves it out.
   - What a loop does next is in `src/shared/loops.ts`; `src/main/loops.ts` carries it out. Rejected: a second store with its own timer, and a `round` choice in the automation form.
2. **A step is a turn of its own, like a bot's run.**
   - So the tasks and cards made in it are the loop's without the Dispatcher having to name it. It waits until the Dispatcher is free and nothing of the user's is held.
   - Rejected: joining the turn under way, which would mix the user's tasks with the loop's.
3. **Each look works from the saved state alone.**
   - A step is due, sent or done. One that was sent and is with nobody after a restart is sent again, with a list of what it already made and the word not to make it again.
   - Pressing Stop on a loop's turn pauses the loop and its running tasks, so the step is not sent again behind the user's back. A turn a usage limit cut off goes on after the reset, unless its loop was paused or stopped meanwhile.
   - A step that fails to get through three times in a row pauses the loop and asks.
4. **The app runs a failed task once more by itself; the second failure counts as "failed twice".**
   - A task that cannot be run again counts at once. A task the user stopped is not a failure.
   - Tasks chained behind the failed one are cancelled as they are today, and the rerun does not bring them back.
   - The loop finishes the round, pauses, and asks with two answers: go on or stop. Going on settles those failures.
5. **At the end of a round the first of these that holds decides.**
   - Nothing left; stop after this round; the limit on rounds; no task and no card; two rounds with nothing merged; a double failure (asks); else the next round.
   - A limit comes before the question, since the loop ends either way.
6. **Only a merge counts against "two rounds with nothing merged".**
   - The rule says merged, so two rounds that only deliver documents end a loop too.
7. **A limit on time or spend ends the loop in two parts.**
   - Its tasks that have not started are cancelled, what runs finishes, then it is over. A higher limit given meanwhile lets it go on.
   - Spend is the loop's tasks and its own Dispatcher turns. Limits are not looked at while it is paused, and at once when it resumes.
8. **Six tasks a round are those the loop's own turns make.**
   - The rerun, follow-ups and what the user picked come on top: refusing those would drop the user's work. A picked task is marked (`loop.pick`), so it leaves the round its own six.
9. **A card made in a loop's turn is the user's alone.**
   - It gets no deadline and no default, and Away does not answer it. Its answer comes to the Dispatcher with the loop's id, or with the word that the loop is over.
10. **Starting, raising or taking off a limit, and resuming need the user's word.**
    - Their own turn, or `user_said` with words found in a message they wrote; a message an automation or a bot sent does not count. Lowering a limit, pausing and stopping are free.
    - Starting and changing limits are not available from Telegram, as for automations.
11. **Pause leaves the merge queue alone.**
    - The loop's running tasks pause and its waiting ones do not start. A PR already in the merge queue still merges. Resume wakes only the tasks the loop's pause stopped, not one the user paused.
12. **One Worker slot stays free of all loops together.**
    - With two slots or more, loop tasks hold at most all but one, however many loops there are. In the queue the user's tasks go first unless the user moved a loop's task up.
13. **A repository that is no longer registered ends its loop.**
14. **`localMergeFlow.test.ts` is two files.**
    - The merge queue's `npm test` ended it at 120 s. It took 76 to 90 s by itself, on main too, so the loops did not slow it down. The tests of the queue's checks are now in `localMergeChecks.test.ts`, the shared set-up in `localMergeFixtures.ts`.
    - Rejected: a longer limit (CLAUDE.md), and shorter time limits inside the tests, which a busy PC would break.

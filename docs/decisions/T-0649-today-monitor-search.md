# T-0649: Today, the Monitor's chart and the palette's results

1. **Today counts open PRs and failed tasks, and an open PR is not drawn as finished.**
   - The user's decision: both are in the numbers. An open PR has the state "In review" with the PR icon and colour the
     sidebar uses, on its row, in its card's head and in the tiles.
   - The order is the same everywhere: merged, in review, running, needs your decision, failed, paused, queued, no code.
   - A code task that ended with no PR ("Done") stays out of the numbers, as before: the audit did not ask for it.
2. **Another day's title is its date.**
   - The title "Today" stood over yesterday's work. The date is written as the day picker writes it.
3. **The only row of a card leaves out what the card's head says.**
   - Only when the two are the same text. Once the summary pass writes what the task changes, the row says that.
   - Rejected: no heading for such a card, as the counts and the repository stand in it.
4. **The cards stand on the head's line on both sides, and tiles that need two rows share them evenly.**
   - The scrollbar's room is always kept and is the right margin, so nothing moves when it shows.
   - The tiles balance by `text-wrap: balance`, which only inline boxes follow: no measuring in script.
5. **The Monitor's chart has a colour each for the five groups that use the most, and one neutral band for the rest.**
   - The same five for the chart, its legend and the table's trend lines; by the metric shown (CPU or memory).
   - Ranked by the last minute, not the last reading, and a group keeps its colour while it is among the five, so the
     colours do not jump. With five groups or fewer, all have one.
   - The IDE and the Dispatcher have no colour of their own any more: they rank as the others do. Rejected: keeping
     theirs, which left three colours for all the Workers.
6. **A message in the palette's results is cut close before the words found, and its place and time are never cut.**
   - 16 characters stay before them. Words that stand together as typed win over an earlier single one.
   - The longer excerpts an agent gets (`search_history`) keep their length before the words.
7. **A task with no PR has its state's icon in the palette's results.**
   - The icon of the Worker screen (`taskGlyph`), so a failed or cancelled task has no check. One with a PR keeps the PR icon.
8. **The palette's field is named by its own word, "Search".**
   - Its name was the "Esc" key cap beside it. No new text: the word already shown in the empty field.

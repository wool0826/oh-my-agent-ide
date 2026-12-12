# T-0342: Bot Home overview cleanup (option 2, PR 1)

1. **Empty sections fold to their heading, in one line above the others.**
   - A section with no rows shows only its heading and its 0, without "None yet". All of them share one wrapping line (`.bh-zero`, flex), above the sections with rows. The sections with rows keep the grid of two, and a last odd one spans the row.
   - Each part keeps the order of the sections. The empty line comes first, as in the T-0338 mock-up, so the order does not jump while counts change.
   - Rejected: hiding empty sections. The heading with 0 says nothing waits there, and it keeps its place for the next row.
2. **Recent lists the bot's last three ended tasks.**
   - Done and merged tasks, plus failed ones the user did not stop, newest first. A merged task is placed by its merge time, others by their end time. Cancelled and stopped tasks are not news.
   - A row shows the title, then the time and `PR #n` (or the task id). It opens the task's Worker, like the other task rows of Bot Home. The icon is merged, check or failed (red).
   - Rejected for now: analysis conclusions of a script's runs. A run keeps the task it made (that task shows here when it ends) but no conclusion text of its own.
3. **A failing script's overview starts with an error band.**
   - Shown in the Overview tab while the bot is in the error state (the script failed three times in a row), under the chips. Its text is `Exit 1 ×3 · <last line of stderr>`, cut at 120 characters.
   - It has three icon buttons:
     - Run now.
     - Output: opens Runs with that failed run on its stderr view. The Changed filter switches to All so the run shows.
     - Fix with builder.
   - It reuses `bt-box` and `bd-err`, with a 1px danger ring.
   - Not on the Runs and Script tabs. Runs lists the failures itself, and Script already has Fix with builder.
4. **The Bots view leaves its list to the sidebar while the sidebar shows every bot.**
   - The view's own list is hidden and the home takes the width only in a wide window (over 900px), with the sidebar open and its Bots section unfolded.
   - At 900px or narrower, with the sidebar closed, or with the section folded, the list shows as before.
   - In the Bots view, the sidebar's Bots section lists every bot, with no "N more" row. That row only opened this view, and without the inner list it would hide bots. Other views keep the cap of five.
   - Folding the section redraws the view, so the list comes back at once.
   - Rejected: hiding the list at any sidebar state. With the sidebar closed or folded, nothing else lists the bots.

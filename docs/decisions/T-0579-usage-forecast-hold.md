# T-0579: Usage forecast ahead of the threshold, and the hold for new tasks

1. **A forecast shown ahead of the threshold needs enough behind it (`usagePace.ts` `firmForecast`).**
   - The last hour's pace counts as soon as it shows a rise (samples 15 min apart, 2 points up), as before.
   - A quiet last hour (samples over 15 min, no rise) says the window lasts, unless even a rise too small to see
     (under 2 points over that time) would use it up before the reset.
   - Otherwise the window's average counts only once the window is a tenth gone (at least 30 min) and 10% used.
   - Else there is no forecast: "No forecast" in the table, no chip, no hold.
   - Why: the average of a window's first minutes swings widely (20% in 20 min reads as "out in 80 min").
   - Rejected: using `paceForecast` as it is (flickers early in a window); a minimum number of samples alone (the
     window average needs no samples).
   - The popover's forecast lines and the chip at the threshold keep `paceForecast` (left as they are), so early in a
     window the popover can name a time where the table says "No forecast".

2. **The chip ahead of the threshold comes up with a margin and goes down late (`usageForecast.ts` `earlyWarning`).**
   - It shows for the account that runs out soonest, when the run-out is at least 5% of the window before the reset
     (15 min for 5h, about 8 h for 7d).
   - Each window is judged on its own, so a 5h run-out at the edge of its reset does not hide a 7d one.
   - Once up it stays while its window still runs out before the reset at any margin, and for 10 min after the
     forecast cleared; a new run-out in those minutes starts the count over.
   - It goes at once when the window reset, the run-out time passed, or the account is off, gone or used up (then the
     limit chip takes over). At the threshold the chip is the warning as before.
   - Rejected: a second chip beside the warning (one place for one message); an OS notification for the early chip
     (the user's own threshold keeps that).

3. **The early chip keeps the warning's look and follows "Run-out forecast".**
   - Same icon, tone and text format as the mock-up's F-A ("5h 62% · 13:05"); its label and tooltip say "Usage
     forecast" where the warning says "Usage warning".
   - With Settings > Accounts > Run-out forecast off there is no early chip and no forecast column. The hold has its
     own switch and works without it.

4. **The hold level is how long before the forecast run-out new tasks wait: 30 min, 1 h (default), 2 h.**
   - As in the mock-up. An account used up counts as out now.
   - Rejected: a percent level (the user already has one for the warning; the hold is about time left).

5. **A held task is `queued` with reason `limit` plus `usageHold`, the time it is expected to start.**
   - No new queue reason: everything that treats a limit wait (order, counts, cancel, the user's hold) works as it is.
   - `usageHold` is the earliest reset among the accounts it could run on, to the minute; it is re-read every 30 s
     and when the accounts, the settings or the task's priority change.
   - Held: only new work (not started, no PR, not finished once), not urgent, not after "start now"
     (`noUsageHold`). A task pinned to an account goes by that account alone; accounts that are off or of another
     provider do not count; an account without a forecast frees the task.
   - Released tasks start by the usual way after a limit, so they still need a slot.
   - A task that waited for another task (`after_task_id`) is held the same way when that task settles.
   - A message to a Worker whose task is held is kept and goes out when the task starts; it does not start it.
     Why: a note to a Worker would otherwise be a way around the hold; "start now" and urgent are the ways.

6. **"Start now" is an icon button on the held row, shown like the other row buttons.**
   - The play icon with `aria-label` and the app's tooltip (`data-tip`; a native `title` is not allowed in the
     renderer, `test/tip.test.ts`); on hover, focus or selection, as the start button of a task the
     user holds (T-0400). The board's waiting card and the waiting card in the Worker view have it too.
   - Rejected: always in sight (it cuts the reason and time off a narrow row).
   - The row reads "limit · 11:33 PM": the time alone, as on the chip.

7. **The Dispatcher starts a held task with `reorder_queue` priority urgent; no new tool.**
   - The create_task result says the task is held, until about when, and both ways to start it.

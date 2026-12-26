# T-0647: the bot screens say what stops a bot and when it runs

1. **A script whose required program is not installed is "Needs setup", and its timer does not start it.**
   - Until now it looked idle and only its last run said "CLI missing". It is now like a secret without a value (follows T-0340, T-0339): the state, the sidebar row, the rail's count and a row in Needs you that opens the Tools tab.
   - The PATH is looked at again on every tick, and the script runs at once when the program is there. Run now still records a run that says "CLI missing".
   - Only the folders of the PATH the app started with are looked in, as before: a program whose installer adds a new folder to the PATH is found after the app restarts.
   - Rejected: showing the state from the last failed run, which stays wrong after the program is installed.
2. **A planned schedule is a row of Planned and no longer a chip too (changes T-0421).**
   - Its row opens the trigger's menu (On, Run now), as the chip did. Events, schedules that are off and those of a paused bot keep their chip, as Planned does not list them.
   - The script's interval is a chip, and its next run is a row of Planned.
3. **A sidebar row says its state or why it fails, then its next run, then the repository.**
   - The end is cut first, so the repository goes last, and only with more than one bot. Rejected: keeping the time in a column of its own, which takes width from the reason.
4. **Run now is off, with the reason in its name and tooltip, for a bot with neither a trigger nor a script.**
   - `aria-disabled`, not `disabled`, so the button still takes the pointer and the focus and can say why (`off` of `iconButton`).
5. **The card's dry run shows its outcome beside the button and scrolls its result into view.**
   - The outcome is in the answer row, which is always in view; the output stays where it was.
6. **Times on the bot screens this change touches are 24-hour in every language.**
   - An option of `clockText` (`h24`), so the other screens that use it stay as they are until their own change.
7. **A new bot reports to Telegram only when Telegram is connected.**

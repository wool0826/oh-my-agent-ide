# T-0874: Double press on the Files button

1. **A press that would put Files away waits 180 ms for a second press.**
   - Closing at once would flash the panel closed and open on every double press. Waiting the whole 500 ms of a double
     press would make closing slow.
   - A second press already on its way down in that time is waited for. One that comes later, within 500 ms, opens the
     panel again on the list.
   - Only this case waits: opening Files and every other rail button act at once, as before (follows T-0256).
2. **Two presses within 500 ms are a double press, by the mouse, touch or keyboard alike.**
   - The time is measured between the presses, as a key press has no click count.
   - So opening Files and pressing it again within 500 ms leaves it open.
3. **The list is shown from its top; the search, the opened days and the loaded pages stay.**
   - Opening Files clears none of them today either.
4. **Only Files has it.** The other rail items have no inner view to come back from.

# T-0730: A task status the app does not know

`taskPhase` gave no phase for such a status, and the request card of T-0695 stopped the whole window from drawing.

1. **It counts as stopped in `taskPhase`, the rule of the cards, the icons and Today.**
   - Only a record saved by a newer build can hold one: no version saved a status that this one does not know.
   - Stopped claims the least: nothing runs, nothing waits for the user, no result. The grey icon stays as it was.
   - Left as they were: Today lists it as it lists a cancelled task, and the task list keeps it with the open ones.
   - The compiler still asks for a line for each new status (`satisfies never`).
   - Rejected: a guard in the card alone, as every other list reads the same rule; hiding the task, as nobody would miss it.
2. **The e2e flows keep their record with the unknown status `merged`.**
   - It was a mistake of the test's, but it is now what checks that such a record does not break the window.

# T-0898: Settings being saved win over an older state

After a custom theme was applied, Settings could keep the old theme in its list and picker. The choices below were not the
user's.

1. **A state made before a save does not take back what the window is saving.**
   - Cause: the window shows a new value at once; a state sent before the save, arriving during it, put the old settings back.
     Settings was then drawn from those, and the next state does not draw it again.
   - The answer of `settings:save` has the number of the last state sent, so the window knows which states are older. The rule
     is in `src/shared/settingsSaves.ts`, used by `readState` and `tryCall` in `ui/core.ts`: every save of settings has it.
   - Rejected: a wait before Settings is drawn (only makes it rarer), and drawing Settings again at every state (closes open
     lists, and still shows the old theme for a moment).
2. **`e2e:pushFirst` takes a channel.** The flow sends the old state during the save, so it fails every time without the fix.
   The older theme flow, which redrew the list by hand around this bug, now only waits for it.

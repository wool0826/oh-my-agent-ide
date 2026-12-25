# T-0640: One table for settings

1. **A setting is one row of `SETTINGS` in `src/shared/settingsTable.ts`: key, type, default and clean-up.**
   - `DEFAULTS` and `fix()` in `src/main/settings.ts` come from it. The next step adds the control, section and label to
     the row (`Setting`).
   - The rows keep the order of the old `DEFAULTS`, so a saved `settings.json` keeps its order too.
2. **`SettingsView` is derived from the table; `shared/types.ts` passes it on.**
   - Rejected: a hand-written type that `tsc` compares with the table, as a new setting would still need two places.
   - `updateSourcePicked` is not a row: the app writes it and it has no default. It is added to the derived type.
3. **A clean-up that goes by another setting gets the settings as given, not as cleaned so far.**
   - The three themes clean the custom themes themselves, so the order of the rows never matters. Before, the order of
     the lines in `fix()` did.
4. **Settings with no clean-up stay without one.**
   - A wrong language or effort in a hand-edited file loads as it did; cleaning it would change what a file loads to.
5. **What old files need stays in `loadSettings`: the dropped switches and the first value of `notifyDone`.**
   - It reads the file before the defaults are put under it, and it is about old keys, not about a setting's value.

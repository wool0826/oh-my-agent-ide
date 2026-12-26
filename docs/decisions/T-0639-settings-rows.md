# T-0639: Settings rows come from the settings table

1. **A setting's row on the Settings screen is the `row` of its line in `SETTINGS`: control, field id, section, label and
   what the control needs.**
   - The kinds of control and the sections are in `src/shared/settingsRow.ts`, the markup in
     `src/renderer/ui/settingsRows.ts`. A new setting is a table row and its label texts (follows T-0640).
   - Rejected: a second table for the screen, as a new setting would need two places again.
2. **A section is `<pane>.<group>`, and its rows stand in the order of the table.**
   - No order number per row. For this, `quickKey`, `customSound`, `voiceBy`, `shellRelay` and the three themes moved in
     the table. This changes the note on order in T-0640 (1): a saved `settings.json` gets its keys in another order,
     with the same values.
   - Headings, and rows that are no settings (accounts, models of the voice engine, tokens, folders), stay in the pane.
3. **A setting with a special look has control `own`, or gets something beside its control, from a hook in its pane.**
   - It still has its id, section and label in the table and is read like the others. Hand-drawn: the home folder, the
     quiet hours, the themes, the font, the mascot's pack, the quick key, the editor, its command, the terminal and the
     update source.
4. **A field that is not on the screen is left out of what the form gives.**
   - Before, each such field had its own fallback to the saved value. A save sends only what changed, so the result is
     the same.
5. **The always-ask rules and the editor with its command are read by hand.**
   - The rules are one setting with thirteen switches, and a typed command changes the editor to "custom".
6. **A number with no clean-up of its own is held between the ends of its control as it is read, not as a file is loaded.**
   - This is what the form did for the archive days; a clean-up would change what a hand-edited file loads to
     (follows T-0640, 4).
7. **One e2e flow walks the table: each row is in its pane, shows its setting, takes a change and saves it.**
   - A new row needs no line there, unless it is drawn by hand. Not in it: the update source (installed app only) and
     the pick of an editor, which have flows of their own.

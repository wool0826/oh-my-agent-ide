# T-0352: The Bots screen after the UI/UX review (T-0349, mock-up T-0350)

1. **The sidebar's Bots section never says "No bots": with no bot it is its heading with New bot, and drafts are counted beside the bots** (report M2, M8).
   - The heading reads `0 · 1 draft` while a builder's proposal waits. New bot is always the heading's `+`.
   - The Bots view keeps its own empty state, so the words and the button are on screen once.
2. **Run now is the play icon; Pause is one toggle with the pause icon, pressed while the bot is paused; Dry run is the terminal icon** (report M7).
   - Paused bots showed a bolt (Run now) beside a play (Resume), and play read as "run". The pressed toggle keeps its label `Pause` with `aria-pressed`; its tint is the warning one, as the paused state is elsewhere.
   - Rejected: a Resume label on the pressed toggle. A pressed button named for the opposite action reads wrong to a screen reader.
3. **Opening the Bots view or a bot scrolls the sidebar to its Bots section** (report M3; `revealBotsSide` in `ui/history.ts`).
   - In a wide window the sidebar is the list of bots (T-0342), so a sidebar left scrolled cut the selected bot's row.
4. **Bot Home's foot is the run counts alone; its last run sits beside the state on the tabs other than Overview** (report L1, L12).
   - The memory file and its size are the Memory tab's (its label already has the percentage).
   - The strip under the header moved the tabs down by 34px only for bots that had run.
5. **The Script tab says each thing once** (report L2).
   - `Analyses a day` reads `6`; when the version was approved is the state chip's tooltip; the hash chip starts with `sha256`; the Versions box is as tall as the settings beside it.
6. **New bot: every label is at the top of its row, Precheck shows an example command, and Run from shows the command from its start on up to two lines** (report L3).
   - The example is a placeholder value, not a sentence. The whole command is still the tooltip and the copy button.

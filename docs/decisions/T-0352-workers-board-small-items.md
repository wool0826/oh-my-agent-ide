# T-0352: Workers, Board, sidebar and Settings after the UI/UX review (T-0349, mock-up T-0350)

1. **The Worker list's heading counts the Workers waiting for the Dispatcher** (report M4; changes the rule of `stateCounts`).
   - They were left out on purpose because they are not queued, so six rows could read as five. They are counted on their own, after the running ones.
2. **On the Board a task is in one column: a Worker whose decision waits for the user is only in "Waiting on me"** (report M5, option A of the mock-up, chosen by the Dispatcher; `boardWorking` in `shared/board.ts`).
   - A Working card of a Worker that waits for the Dispatcher says so in orange. A waiting Worker with no decision card keeps its Working card, its state in blue as "needs your decision" is everywhere (report M6).
   - Rejected (option B): keeping the Working card with a blue chip. The column counts would still add up to more than the tasks.
3. **The view tabs do not move when the Board turns the sidebar into a rail** (report L7).
   - `tabs-keep` on the window while the Board is on and the sidebar is a rail only because of it; a sidebar the user folded, or a narrow window, keeps the tabs at the rail as before.
4. **In the sidebar a selected row's buttons take room only while the row is pointed at or focused** (report L8).
5. **Text buttons are pressed in 24px of height** (report M9).
   - `Clear` in the Queue heading is 24px high. A link button's press area reaches 4px over and under its line (a pseudo-element), and a chat event's title gets 4px of padding taken back by a negative margin, so no line moves.
6. **Sentences that explained a control are tooltips, and the empty terminal says `No commands run`** (report M10).
   - Settings > General: "Closing a laptop lid still puts it to sleep" is the tooltip of `Keep awake`.
   - `sug.hint`, `mem.promoteHint` and `plan.autoHint` were tooltips already; `mem.prefIntro` is not drawn anywhere.
7. **Small ones** (report L4, L6, L9, L10).
   - A Worker's composer says `Message W-03` in one pane too.
   - The palette's `Esc` key cap is in the primary text colour (4.15:1 before).
   - A tooltip of a control in a dialog's head goes below it, so it does not cover the button or the keys beside it.
   - Settings > General: the row under the `Status` heading is `Checks`.
8. **Nothing was changed for cut titles** (report L5).
   - `ui/tip.ts` already shows the whole text of any cut line under the pointer or in the focused control (`isCut`); the review's check only looked for `title` and `data-tip` attributes.

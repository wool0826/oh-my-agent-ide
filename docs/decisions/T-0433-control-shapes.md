# T-0433: One shape for tabs, link-style buttons, armed asks and popovers

1. **A bot's tabs are the large segmented control, like a Worker's (UI audit C7, option B of T-0425).**
   - `botTabs.ts` draws `seg seg-lg bt-tabs`; the glide pill comes from the shared segmented code. `.bt-tabs` keeps only its place in the panel.
   - Rejected: keeping the underline tabs; they were the only underline tabs left in the app.
2. **A link-style button that stands alone is a ghost text button at 28 (`btn btn-sm btn-ghost`, UI audit C21); a link inside a sentence stays a link.**
   - Moved: the sidebar headings' actions (`.h-act`, Start all held is an icon button), Merge on a PR (`.prmerge`), the empty inbox's way on (`.goto`), the error line's buttons (`.cbtn`), More lines (`.o-more`), the toast's action (now `.toast-act`), Show all done and the compare card's Changes.
   - Kept as links: Show more inside a result, Reply, the footer links of a shell run, the follower list and the Dispatcher's Stop in its status line, because they sit in running text.
   - The class names stay as hooks; a larger button in a heading or a badge line takes the old height through negative block margins (follows T-0401).
3. **A press-twice button looks the same everywhere once armed: same size, filled red to remove, green to merge (UI audit C2).**
   - `sureCls(on, kind)` in `src/shared/controlSize.ts` gives `sure` or `sure sure-go`; one CSS rule fills them. It replaces `.mact.sure`, `.prmerge.sure`, `.h-act.go.sure` and `.bot-dlg .btn-danger.sure`, and the rollback and bundle merge asks now show it too.
   - The ask itself stays the one from T-0398 (`armSure` in `ui/sure.ts`: lapses after `SURE_MS`, Escape or a press elsewhere takes it back); what cannot be undone keeps its dialog (`confirmAsk`).
4. **Every popup that opens beside its owner is on the level-1 surface rule, and a panel popup's head is `.pp-hd` (follows T-0417).**
   - The usage popover (`.upop`) joined the level-1 rule instead of its own copy of it.
   - The colour picker's head is `dlgHead` (mono title, reset as a 28 ghost tool) and its sides use `--pop-inset`.

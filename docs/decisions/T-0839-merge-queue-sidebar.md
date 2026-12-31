# T-0839: The merge queue in the left sidebar

The user chose option A of the mock-up T-0838: a section above the waiting tasks, seen from every view. The choices below were not the user's.

1. **The section is the only list of the queue.**
   - The Worker view's list and the sidebar's "Merge queue n" button are gone. The CI waivers of the merge policy (T-0424) moved with the list, above its rows, and keep the section on screen while one is in force.
   - A PR the queue lists, in line or left, is not among the PRs in review. "Merge n" stays in that section's heading and still counts one that left and is ready again. A loop's card keeps its own tasks' PRs: it lists a round, not what is in review.
2. **What the section shows is worked out in `shared/mergeSide.ts` from `queueRows`.**
   - The merge under way is the first entry in a phase, not the first in line: one its Worker's turn holds keeps its place while the next goes on.
   - Tasks that start after a merge come from `nextOf` (`shared/taskLine.ts`), as in the chat's request cards.
   - Rejected: a second copy of the queue's rules for the sidebar.
3. **Whether a PR gets its screens compared is on its queue entry (`screens`), from the queue's first read of it.**
   - By the files it changes and the `e2e:visual` script in the repository's checkout; what the check itself then finds in the merged tree goes first. Not for a build-only policy or a PR the user let merge without the comparison.
   - Beside it, `runs`: the build alone, or nothing where the repository has no script to run. Without it the steps would show tests that never run, and tick them.
   - Rejected: asking GitHub for the files when the PR joins the line. The steps are drawn only once it is its turn, and that read has them.
4. **The last merges are the five newest merged tasks, folded.**
   - From the tasks' own merge time, so a merge made by hand is among them. Nothing new is stored, and the fold is not remembered over a restart.
5. **The rail's button counts what left before what is in line.**
   - Red while something left the queue, as that is what the user may act on; else the line's count, with the glyph blue while something is merged.

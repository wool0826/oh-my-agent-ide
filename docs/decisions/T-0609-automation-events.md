# T-0609: What counts as a new event for an automation

1. **A PR from the branch of a task still open is the app's own.**
   - The PR's URL gets on the task only when the Worker's turn ends, so until then the branch tells (follows 276:
     PRs the app's Workers opened do not count as "PR opened"). "Merge conflict" uses the same rule. A fork's branch of
     the same name does not count.
   - From the branch of a done, failed or cancelled task it was the user who opened it, so it still counts. A Worker's PR
     whose task is cancelled before the next look (3 minutes) counts too.
   - Left out: "PR comment". GitHub's list of comments does not name the PR's branch, so a comment on the PR during the
     turn that opened it still sets it off.

2. **A row numbered below everything read so far is old, unless GitHub had listed all there is.**
   - A look reads the newest 20 or 30 rows. The lowest number read is kept per watch as `autoFloor`, next to `autoSeen`.
     An unseen row below it was there but not listed, so it is only noted.
   - When a look gets fewer rows than it asked for, nothing was hidden and the floor is 0: an old issue that gets the
     label, or a PR opened again, is still new.
   - With 30 or more labelled issues or review requests, an old one that comes in may also have been labelled just now.
     GitHub's list does not say which, and it is taken as old.
   - Rejected: only the highest number seen (the audit's proposal). A CI run under way that fails after a newer one, and
     an old issue labelled now, would never set anything off.
   - Rejected: reading more rows. It only moves the limit.

3. **An id GitHub still lists is never forgotten, and one forgotten below the rows read stays old.**
   - The 200 remembered ids are filled with the listed ones first. One that falls off below the rows read raises the floor.

4. **A PR whose conflict GitHub had not worked out at the first look is noted as unsure.**
   - It turns out in conflict: it was so already. It is seen without a conflict: a later one is new, on the same head too.
   - Rejected: noting it like a conflict. GitHub often answers "unknown" for every PR at the first look, so a real
     conflict later would go unheard until the next push.

5. **State from an older version keeps its list, and the floor is worked out at the first look after the update.**
   - At that look the lowest id seen counts as the floor when GitHub had more rows than it listed; otherwise nothing was
     hidden. A run or a conflict numbered below it that is new in that one look is taken as old.
   - `autoSeen` keeps its form, so an older version can still read the state.

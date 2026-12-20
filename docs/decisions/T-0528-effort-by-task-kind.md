# T-0528: Effort by the kind of task

1. **A task with no effort on create_task gets one by its kind, never above the Worker default.**
   - `src/shared/taskEffort.ts`: trivial (a lookup or simple file, kind other) → low; mechanical (conflicts, rebases,
     CI or test fixes, renames, typos and wording, review comments, follow-ups, reverts) → medium; ordinary code,
     research, reports, mock-ups and design → the Worker default (Settings, high).
   - Why: the T-0527 report found 14 of 24 tasks ran at high only because no effort was set (avg $5.70 against $2.71
     for medium tasks); the Dispatcher's rule 7 only advised medium. A default does what the advice did not.
   - The kind comes from the title (and kind, plan_first, the design model, bot builder, built from a mock-up), since
     create_task's schema stays as it is. Design, debugging, investigation, races and concurrency, security, audits,
     migrations, refactors, performance, causes, crashes, leaks, hangs, risks and comparisons keep the default even
     when the title also looks mechanical. A title that starts by making something ("Add…", "Show…", "Let…") is feature
     work, also when it names a mechanical word ("Add a rebase button").
   - Only create_task (and revert_task) get the default; bot analyses, memory tasks, compare runs and reruns keep what
     they had (a rerun keeps its task's effort).
   - A default equal to the Worker default is stored as null, so a later Settings change still applies to it.
   - Rejected: a new `nature` field on create_task (schema change); raising design to xhigh by itself (costs 2.5–3×
     per decision 90; the Dispatcher still asks for it).

2. **The Dispatcher's rule 7 and create_task's effort description are written from the same module.**
   - `effortRule()` and `EFFORT_FIELD` name the same levels; a test checks them. The create_task result says when the
     app set an effort, so the Dispatcher can amend it with update_task.

3. **The model is not changed by kind.**
   - Workers are reused only on the same model (`shared/routing.ts`), so a Sonnet default for mechanical work would
     start fresh Workers instead of reusing the ones that know the code, losing the cache and context it saves.
   - Model stays: the Worker model (opus) by default, fable only when the Dispatcher picks it for design; model_id wins.
   - Rejected: the report's "mechanical → Sonnet" path, until routing can reuse a Worker across models.

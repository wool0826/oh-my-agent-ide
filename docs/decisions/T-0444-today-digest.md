# T-0444: The Today view, a daily digest in place of History

1. **The sidebar's History section is replaced by one Today row that opens a main-area view (option B of T-0443).**
   - Chosen: the row sits where History was, always shown, with the count of tasks done today as its badge. It
     opens `today`, a view with no right sidebar of its own (as the Monitor). The rail's done button and the
     mascot's done state open the view too (`railOpensView`), instead of scrolling to a section.
   - Removed with it: the expandable "Done today" list (`doneList`, `recentlyFinished`, `DONE_SHOWN`), its toggle and
     strings, and the Worker list's "today" filter that History's rows set. A saved screen whose filter was "today"
     comes back with none (`restoreScreen`).
   - Rejected: keeping History beside the new row (two ways to the same work); a palette entry or a shortcut for the
     view (not asked for; the row and the rail button are enough).

2. **A topic is a `topic` label on the task, set by the Dispatcher; tasks with none take their parent's.**
   - Chosen: `create_task` takes an optional `topic` (one line, at most 40 characters). A task with none inherits the
     label of the task it follows up (`parentId`), reruns (`rerunOf`) or waits for (`afterTaskId`); a rerun copies it.
     Labels match with case and spaces aside. A task with no label anywhere is a topic of its own, named by its title.
   - Why: the Dispatcher already knows which tasks belong together when it hands them out, so grouping costs nothing
     and does not need a model pass of its own.
   - Rejected: clustering titles by similarity or asking a model to group the day (cost on every change, unstable
     groups); grouping by repository (one repository holds many unrelated topics).

3. **Summaries are one batched Haiku pass over only the topics whose tasks changed; results stand in until then.**
   - Chosen: a topic's summary keeps the signature of the tasks it was written from (ids, states, PR state, result
     text). A topic is sent again only when that signature changes; a task in progress counts by its id alone, so its
     steps do not cost a pass. Topics with no result yet are not sent. One `claude-haiku-5-5` call with no tools and a
     JSON schema answers all stale topics of a day at once; its spend is counted with the Dispatcher's.
   - The window asks for a pass only while the view is open and the tasks have been still for 1.5 s; a pass that
     failed is not repeated for the same tasks until they change or the user presses Summarize again (force).
   - Fallback: with no summary (no account, a failed pass, or before the first), each task's first result sentence
     shows, oldest first, with its task id and PR number as links. Task ids and PR numbers in a summary become links
     only when they belong to that topic.
   - Rejected: summarizing every topic on every change (cost); summarizing in the background with the view closed
     (spend nobody looks at); a per-task summary pass (many calls for the same text).

4. **Summaries are kept by day for 60 days in the state file and read over IPC, not sent with every state.**
   - Chosen: `today` in the state file, read with `cleanNotes`, which drops bad entries and days past 60 and keeps
     extra fields harmless. The window reads a day's summaries with `today:notes` and asks for a pass with
     `today:summarize`. The day picker lists today and each earlier day with work in the last 30 days.
   - Why: the summaries matter only on this view; putting them in every state broadcast would send them on every task
     change.

5. **E2e flows that reached a Worker through History now go through Today; two layout flows use other rows.**
   - Chosen: flows in `workers`, `chat` and `voice` open Today and click a task link. The tooltip flow in `access`
     uses PR rows for cut and short titles; the section-spacing flow in `layout` uses a held task's Queue section.
   - Fake agents: `@fake task … topic=<label>` sets a label (`_` for spaces); fake summaries name their tasks;
     `e2e:todayFail` and `e2e:todayAsked` let a flow fail a pass and see what each pass was asked.

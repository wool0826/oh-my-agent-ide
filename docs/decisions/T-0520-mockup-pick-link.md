# T-0520: Mock-up pick carried into the code task

1. **A decision card is tied to a mock-up task by `request_decision`'s `mockup_task_id`, or by a ref its report named.**
   - Stored as `Decision.mockupTask`; an unknown id refuses the card (ids match in any case). Without the id, the newest `kind: 'other'` task whose `links` or `files` hold one of the card's per-option refs (its own or its questions') is taken.
   - Only per-option refs count: a link in the question or its context (a PR, an audit report) would tie unrelated cards to whatever task named it.
   - `update_decision` keeps the tie as it was.
   - Why: the Dispatcher already puts each mock-up's artifact in `refs`, so the five hand-wired pairs this round would have been tied with no new step.
   - Rejected: using `Decision.taskId`, which Worker cards use and the inbox and cancel paths read as "asked by this task".

2. **Every "[Decision answer]" of such a card names the mock-up task and the chosen option's links.**
   - The inbox answer, a chat reply, `close_decision`, a deadline and an Away settle (late or at once) all add one line from `mockupNote` (`shared/mockupPick.ts`).
   - The chosen option is its label as written, or the one label a free-text answer contains; several-question cards give one pick per answered question.

3. **`create_task`'s `mockup_task_id` fills the code task from the mock-up.**
   - The prompt gets `Mock-up`, `Chosen option` and `Build from` lines unless it already names the task, the option and every link; the repo, topic, area and scope come from the mock-up when left out (scope's change becomes the chosen option).
   - The newest answered card counts; a card still open refuses the call, so a code task is not built before the pick. With no card at all, the mock-up's own links go along.
   - An answer that names no option (free words, two labels) goes in as `The user's answer`, with every mock-up link, so the Worker does not pick one itself.
   - `create_chain` does not take it: chains are follow-ups of one request, and a mock-up's code task is one task.
   - Why: the Dispatcher wrote these by hand each time; the rule lives in a pure module with a unit test.
   - Rejected: creating the code task by itself on the answer. The Dispatcher still decides the task (kind, repo, effort, chaining).

4. **The two tasks point at each other with the revert links' chips.**
   - `Task.mockupOf` on the code task; the mock-up shows the newest task built from it that still stands as a revert does (`standing`: not failed, cancelled or closed unmerged). Done cards and result rows show them next to the revert links (follows T-0493), so no screen or layout changes.

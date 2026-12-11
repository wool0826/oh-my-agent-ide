115. **Best of two: one task on two models, and the user picks.**
    - **Why now:** with Claude and ChatGPT accounts both usable, the same task can be tried by two different agents. It costs twice the usage, so it is never automatic: the Dispatcher starts it with `compare_task` only when the user asks to compare, or for a design question with more than one reasonable answer.
    - **Two attempts:** two new Workers, each in its own worktree and branch, get the same instructions plus a note that this is one of two attempts: commit, do not push, do not open a PR, and report the trade-offs.
    - **Which models** (`compareModels`): the Worker model, and one that differs from it as much as the accounts allow: a model of the other provider if it has an account, else the design model, else any other model. With a single model there is no comparison.
    - **Picking:** the inbox shows the two side by side under "Compare", each with its Worker, model, status, report, a way to its changes and "Use this one" once it has finished. The picked Worker is told to push and open the PR as for any task; the comparison then leaves the inbox.
    - **The other attempt** is left as it is: its Worker stays, with its branch local and unpushed, until the user archives it. Nothing is deleted on a pick.
    - **Two, not N:** more attempts multiply usage and make the choice harder to read in a sidebar.

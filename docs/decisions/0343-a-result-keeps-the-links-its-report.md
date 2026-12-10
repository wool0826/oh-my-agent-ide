343. **A result keeps the links its report made, and its card lists only that turn's** (T-0263, brought back by T-0283).
   - Once a LINK:, FILE: or label line ("아티팩트: …") names an artifact, an artifact that only a sentence names
     ("이전 아티팩트(…)는 건드리지 않았고") is not a result; without such a line, prose artifacts are kept as before (follows T-0089).
   - A link in the task message is not a result unless a LINK: or FILE: line names it (a page updated in place). Only the task message counts:
     links in a later follow-up, review or CI message are not stored apart, so they follow the prose rule above.
   - Links are compared by `linkKey`: host case, http/https, `#fragment`, trailing `/` and an artifact's `?query` do not make two links.
   - Each result card stores its own report's links (`ChatItem.links`); the card and inbox row list those, the Worker summary and task
     list the task's links added up over its turns. Cards saved before keep showing the task's.
   - An untitled artifact shows the first 6 characters of its id beside its host, so two can be told apart.
   - Rejected: dropping every prose artifact (breaks T-0089 reports without LINK: lines); unifying `/artifact/{id}` with
     `/code/artifact/{uuid}` (needs the server). A second PR of the same task stays a plain link for now (state chips per PR is a separate task).

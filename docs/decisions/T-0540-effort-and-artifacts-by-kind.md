# T-0540: Effort and the Artifact tools by the kind of task

1. **Only clearly mechanical titles lower a task's effort; bug, CI and test fixes keep the default (changes T-0528 decision 1).**
   - Mechanical (medium) is now named by how the title starts:
     - resolving conflicts, a rebase, a rename;
     - fixing typos or lint errors, rewording, addressing review comments;
     - a revert of a task or PR (`Revert T-…`, the title `revert_task` writes), whatever the reverted title names.
   - Korean titles name their verb last. They count as mechanical only when they end with 충돌 해결, 오타 수정,
     문구 수정 or 이름 변경, and only when the title does not also make something (기능, 추가, 지원, 구현, 감지,
     규칙, …). So "머지 큐 충돌 해결 로직 개선" keeps the default.
   - "전체" or "모든" lookups are not trivial.
   - Trivial (low, kind other) is a lookup, a count, or a simple file ("Make a very simple YAML file"). An adjective
     alone ("간단한 보고서") is not enough.
   - Why: the T-0535 audit found real work lowered by a word anywhere in the title. Of the 542 board tasks, the old
     rules lowered 9 and the new ones lower 2 (a merge with conflicts and the YAML file). Among those the old rules
     lowered were "Revert a merged task (tool + button)", "Enhancement 3: prevent parallel UI work conflicts" and
     "Stabilize flaky e2e flows and CI timeouts". Their titles are in `test/taskEffort.test.ts`.
   - CI failures, failing or flaky tests, broken builds and follow-ups were dropped from the mechanical words, since
     they are often real bugs. The Dispatcher can still pass `medium` when it knows a fix is small. Rule 7 and
     create_task's description say so.
   - Rejected: adding more feature words next to the old unanchored list. Each new title would need one more word,
     and in doubt the default should win.

2. **Every kind-other task and every code task built from a mock-up has the Artifact tools (changes T-0531 decision 1).**
   - Mock-ups must be published as artifacts (the Dispatcher's rule on mock-ups). Reports and research are usually
     published too, and their prompts do not always say "artifact". A code task from a mock-up (`mockupOf`) may read
     the mock-up's artifact.
   - Other code tasks still get the tools only when they speak of artifacts or publishing, which keeps T-0531's saving
     where most tokens go.
   - Rejected: adding the words of each publishing kind (시안, mock-up, report, …). It misses titles that name none of
     them and would break again with the next kind. A create_task flag was also rejected: it changes the schema, and
     the Dispatcher would have to remember it.

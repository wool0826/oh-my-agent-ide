# T-0611: Where a Monitor command counts as a shell command

The user decided that Monitor follows the same rules as Bash (T-0603). Four tool lists still named only Bash and PowerShell.

1. **A commit, a push or a new branch made through Monitor counts.**
   - It opens a follow-up task (`followUp.ts`) and has the task's branch read again (`workers/messages.ts`), as with Bash.
2. **Monitor is never a command in the way of a message (`longCommand.ts`).**
   - It answers at once and its command runs in the background from the start, so there is nothing to move there.
3. **Monitor does not count as reading or posting PR comments (`prComments.ts`).**
   - Its result comes before the command prints anything, so it holds no link of a posted comment. Such a comment is still
     known by the Worker mark.
   - Rejected: counting its reads. A watch for new comments (`since=…`) shows none of the earlier ones, but they would be
     marked seen and never reach the Worker. Not counting costs at most a comment the Worker sees twice.

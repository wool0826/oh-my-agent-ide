# T-0726: a company GitHub whose address does not say "github"

1. **A remote is on GitHub by its host, not by the word "github" in its URL.**
   - `onGitHub` in `src/shared/ghHost.ts` (follows T-0723): github.com, the host in Settings, a host `gh` is signed in
     to, or one with "github" in its name. The word in an owner's or a repository's name no longer counts.
   - `isOnGitHub` in `src/main/repos.ts` reads `gh auth status` only when nothing else says yes, and keeps the hosts for
     five minutes (one minute when it finds none). Only the unindented host lines are taken; nothing `gh` says of an account is kept or logged.
   - Rejected: `gh auth status --json hosts`, which an older `gh` does not have; reading `hosts.yml`, which can hold tokens.
2. **An ssh alias is left to `gh`.**
   - `gh` reads `~/.ssh/config` itself. When it says that no remote points to a known GitHub host, the status shows no PR
     list, as for GitLab, and no error.
3. **A PR or an issue in a text is known by the form of its address, on any host.**
   - `/owner/name/pull/N` is GitHub's own form (GitLab and Bitbucket write theirs otherwise), and texts are read where
     neither Settings nor the repositories are known. Which repository it is in is still compared with its host.

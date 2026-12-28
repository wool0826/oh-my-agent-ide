# T-0723: a repository's own GitHub host

1. **Work in a repository uses the host of its remote; the host in Settings is for work without one.**
   - With `GH_HOST` set, `gh` looks only at a folder's remotes on that host, so a github.com repository found no PR while
     Settings named a company host, and the reverse.
   - `ghEnv(repo)` in `src/main/repos.ts` gives the environment; the rule is `ghHostEnv` in `src/shared/ghHost.ts`. It
     also wins over a `GH_HOST` the app was started with. A local-only repository counts as none.
   - The host is read by the parser that already told whose PR a URL is (`remoteParts` in `src/shared/prOwner.ts`);
     `ghRepoRef` uses it too, so there is one parser. A port and a leading `www.` are dropped, as `gh` does.
2. **A remote that does not say its host leaves `GH_HOST` out.**
   - An ssh alias is a name without a dot (`github-work`) or with an ending no host has (`github.com-work`). `gh` then
     finds the host from the remote itself, and it reads `~/.ssh/config` for that.
   - Rejected: the host in Settings as a guess, which is the reported fault again; resolving the alias in the app with
     `ssh -G`, a second reader of what `gh` already reads.
   - The issue list and the automations' GitHub events name the repository (`-R host/owner/name`), where an alias means
     nothing: `ghTarget` in `src/main/repos.ts` asks `gh repo view` in the folder for the host, once per alias.
   - An alias that looks like a real host (`work.github.com`) cannot be told from one and is taken as written.
   - An https URL is always taken as written: ssh's config has no say in it, and a company host may have no dot.
3. **A Worker's session really gets the `GH_HOST` its instructions name.**
   - The instructions said it was set, but only one the app was started with ever reached the session.
   - All Codex sessions share one process, so theirs goes to the thread's commands (`shell_environment_policy.set`), as
     one dotted key, which leaves the user's own policy as it is. An alias sets it empty, which `gh` reads as not set.
4. **Also by the repository: run and setup commands, `!` commands, terminals, a bot's script and precheck.**
   - They run in the repository's folder, so a `gh` there has the same need.
   - Left as they are: `git` commands (`GH_HOST` has no say in them) and calls that take the host from a PR's URL.

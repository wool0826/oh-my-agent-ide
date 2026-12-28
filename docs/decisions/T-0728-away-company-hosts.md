# T-0728: Away and merges on a company GitHub host

1. **A PR is told by its host, its owner/repo and its number.**
   - `prId` in `src/shared/prOwner.ts` reads it from an address, from the start of the text. Before, the reader looked for
     `github.com/…` anywhere, so an address on another server with that in its path passed as the task's own PR.
   - Follows T-0726: any host can be a GitHub, so the host is compared and not judged.
2. **A name without a host is on the host the session runs with.**
   - `GhHosts` in `src/shared/ghHost.ts`: `named` for `-R o/r` and `gh api repos/o/r/…`, `folder` for a PR by number or
     branch. Both are the session's `GH_HOST`. A line that sets `GH_HOST` or `GH_REPO`, or uses `--hostname`, is refused
     as before, also when it names the right host.
   - A host with a port in `-R` or an API address is refused: `gh` goes to that port, which may be another server. In a
     PR's own address `gh` leaves the port out, so it is left out here too.
3. **Behind an ssh alias only what is certain is merged.**
   - The session has no `GH_HOST` then. `gh` finds the folder's host itself, but takes `-R o/r` and `gh api repos/…` to its
     own default host. Away asks `gh` for the folder's host in the lookup it already did for a PR not on record, and
     merges a number, a branch or a full address. A repository name without a host is refused.
   - This is stricter than before for a github.com repository behind an alias. Rejected: taking github.com for the
     default, which is wrong when `gh` is signed in to the company host only.
4. **The gate for `request_merge` is strict the other way.**
   - It stops a Worker's merge of its own PR, so what may be that PR is stopped: with the session's host not known, the same
     owner/repo and number on any host, and an API merge by its number alone. An API merge that names another host than the
     session's also goes by its number alone, so one of another repository there with the same number is stopped too.
   - An address of a PR that cannot be read is stopped, as a PR in a variable is.
5. **An API address of a company server is read like github.com's.**
   - `ghApi` takes `api/v3/` and `api/` before `graphql` off the endpoint and says the host. The always-ask rules read the
     same endpoint, so they now also see a delete or a merge written with a company server's full address.
6. **The diagnostics report hides every repository host but github.com as `<repo-host>`.**
   - They come from the registered repositories and the tasks' PRs. The host in Settings stays `<company-github>`.
   - A name without a dot (an ssh alias such as `work`) is hidden only where an address, ssh or `gh` names it as a host.
     Rejected: replacing it everywhere, which garbles the report when the alias is a plain word.

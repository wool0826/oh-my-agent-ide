# T-0340: Bots manifest requires, env and model (option 1, PR B)

1. **`bot.json` gets `requires` (program names) and `env` (plain name-value pairs); both are approved with the package.**
   - `requires`: up to 10 names with no path (`gh`, `sentry-cli`), each once.
   - `env`: up to 20 upper-case names, one-line text values up to 1,000 characters.
     - Its names follow the secrets' rule, so no `PATH`, `NODE_OPTIONS`, `OMA_…` or `GH_HOST`.
     - Also refused: names a shell or git runs (`BASH_ENV`, `GIT_…`) and TLS switches (`NODE_TLS_REJECT_UNAUTHORIZED`).
     - A secret's name, or one that reads like a credential (`…_TOKEN`, `…_PASSWORD`, `…_API_KEY`), is refused: such a value must not sit in `bot.json` in plain text.
   - Why: the approval hash already covers `bot.json`, so nothing new is needed to keep them what the user approved.
   - Rejected: letting the script read the app's own environment for these. It is filtered on purpose (`scriptEnv`).
2. **The card and the Script tab's Settings show `Requires`, `Env` and `Model` as rows of their own.**
   - `Env` shows `NAME=value`, not only the names, so a changed value is a marked row on the card.
   - `Model` moved out of the `Analysis` row ("worker · claude-…"). It shows the short name (`Sonnet 5.5`), or `Default` for the Worker model in Settings.
   - Cards made before this keep their old rows.
3. **A required program missing from the PATH fails the run before the script starts: `CLI missing · sentry-cli`.**
   - Each folder of the app's PATH is checked, with PATHEXT endings on Windows, for a file that can be run.
   - The check runs after the secrets check, so a bot with a secret to set still shows Needs setup (T-0339).
   - It counts as a failure (error `cli`, backoff, error state after 3), as `Did not start` does today.
   - Why a run of its own: the script would only fail inside with a message that differs by program and OS.
4. **`env` values go into the script's environment, under its secrets and the app's own variables.**
   - Order: the runtime's switch, `GH_HOST`, `env`, secrets, then `OMA_STATE`/`OMA_PREV`/`OMA_BOT`.
   - The names never overlap: secrets and reserved names are refused in `env`.
5. **The approval card shows each missing program as a warning pill, `sentry-cli · Not found`, next to the secret pills.**
   - It is checked once, when the card is made.
   - Programs that are found get no pill. Option 2's Tools tab (#22) lists all of them, with Found and Check again.
6. **A dry run still runs a draft whose program is missing, and reports it as `cli`.**
   - The builder then sees how the script fails, and the card's dry run shows the same pill.
   - Rejected: refusing the dry run. The builder could not try a script that handles the missing program itself.

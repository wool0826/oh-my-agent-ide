120. **The app says when a newer version exists.**
    - **Why:** there was no way to learn of a new version short of building one. Each version was built and installed by hand.
    - **The check** (`main/update.ts`): one anonymous GET of the public repository's latest release, 20 seconds after launch and every six hours. It sends nothing about the user or the app's data. No releases yet (404) or a rate limit simply means no answer.
    - **What counts** (`shared/update.ts`): a published release (not a draft or pre-release) whose tag is three plain numbers greater than the running version.
    - **What the user sees:** a dot on the gear, "Get 0.5.0" beside the version in Settings, and one notification. The link opens the release page in the browser.
    - **Since decision 212** this is the macOS path, and the Windows fallback when a release has no `latest.yml`.
    - **No automatic install.** The installer is unsigned, and an app that downloads and runs an unsigned installer by itself is a worse habit than a link. Auto-update can follow code signing.
    - **Publishing:** a pushed tag builds the installers and makes a draft release (decision 207, docs/RELEASING.md).
    - **Off switch:** "Check for new versions" in Settings → General.

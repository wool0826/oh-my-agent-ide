# T-0519: Update from main by default and update_app

Follows T-0491 (updates from main) and T-0486 (run_script's user-only card).

1. **The update source is main where the app's own repository is registered, until the user picks one.**
   - `sourceOf` (shared/update.ts): the picked source (`updateSourcePicked`), else main when a registered repository
     with a remote is github.com/wool0826/oh-my-agent-ide, else releases.
   - Every save wrote the old default `"updateSource": "release"` into settings.json, so a stored value is not a choice.
     Only a save whose source differs from the one in use is a pick (the window sends the shown source with every save).
     A release pick from before T-0519 is read as the default once; picking it again keeps it.
   - Rejected: main for everyone (an installed build without git and npm would only fail to build); rewriting the
     stored value at launch (it would also take back a release pick, and still not tell a pick from the default).
2. **update_app only posts a card; the user's own press starts the update.**
   - Like run_script: `userOnly`, so Away never settles it; no deadline; close_decision and update_decision refuse it.
     One open card at a time.
   - Refused where the app cannot build itself (a run from a checkout, macOS), with the source on releases (the
     user's choice stays), while checking, or with no newer main.
   - With Workers running when it is posted, its yes is "Update after Workers finish". A plain "Update" answered
     after Workers started is refused, and the Dispatcher is told to ask again.
   - The yes reuses the Settings Update path: build main, download it from this computer, and install through the
     usual quit (Workers and sessions stopped, state written) once no Worker runs, no task is queued and no Dispatcher
     turn is under way. A build already ready or under way is armed instead of built again.
3. **app_build_status says how to update when a rebuild is needed.**
   - A "To update:" line: update_app, releases only, or by hand. The prompt sends the Dispatcher there instead of
     telling the user to pull and build by hand.

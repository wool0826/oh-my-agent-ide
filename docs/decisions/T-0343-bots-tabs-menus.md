# T-0343: Bot tabs and menus (option 2, PR 2)

1. **A trigger bot has Overview and Runs; a script bot adds Script and Tools.**
   - A bot with no script has no manifest, so it has nothing for Script or Tools. The MCP servers of option 3 may give it a Tools tab later.
   - The count next to Runs is the number of runs the bot keeps: a script's runs, or its triggers' runs.
   - A missing secret (Needs setup) now opens Tools, where the secrets moved. It used to open Script.
2. **A trigger bot's Runs is a table of its triggers' runs, with a Rerun of each trigger.**
   - Columns: Time (opens the run's chat), Trigger, Result, Duration, Task, Rerun.
   - Task is the first task the bot made between the start and the end of that run, then `+n` for any more.
   - Rerun fires that trigger now through the bot (`bot:rerun`, `triggerRunPlan`). The trigger must still be the bot's.
   - A schedule reruns with its prompt. An event (CI failed, PR opened, and so on) has no event to hand over again, so it runs as a sweep of what is open for that event, the way bot Run now does with only event triggers. The chip's Run now uses the same rule.
   - Rejected: running the event's raw prompt with no event, which asks about an event that is not there.
   - Filter: All, Done, Failed. There is no Skipped filter, because a trigger that did not fire leaves no run.
   - Next is the earliest planned run, or Paused.
3. **Script's settings are two boxes: Run and Analysis. What is about access moved to Tools.**
   - Run: script, runtime, every, time limit, output cap, GitHub. Analysis: analyze when, not compared, analysis, model, analyses a day, cooldown. This follows the T-0338 decision note.
   - GitHub sits in Run, since the token goes to the script.
   - A value that `bot.json` left out shows its default, dimmed.
   - Requires, Env and Secrets left the settings list for Tools.
4. **Tools lists CLI, Env and Secrets.**
   - CLI: each program in `requires` shows Found or Not found on the app's PATH. A Not found row has Check again, which reads the PATH again (`bot:clis`). No version is shown, because reading versions would run each program.
   - Env shows the values from the approved `bot.json`, read only. There is no Add button, because a change goes through a new version and its approval.
   - Secrets keeps its set, change and clear rows from Script.
5. **New bot is a menu: Template, Custom, Builder.**
   - It is the same menu in the sidebar, the Bots view and the empty state.
   - Template opens the dialog on the first template. Custom opens it with no tiles and an empty name, job and triggers. Builder opens the request field only.
   - The template grid no longer has the Custom and Builder tiles (`TEMPLATE_TILES`).
6. **A trigger chip opens a menu: Next, On, Run now, Edit.**
   - On switches the automation off and on. Run now runs that trigger. Edit opens it in Automations, which is what the chip did before.
   - Next is empty (—) while the trigger is off or the bot is paused.
   - The last-run chip opens Runs for every bot. For a trigger bot it used to open the run's chat, which the Runs table's Time still does.

# T-0421: No Automations tab in the right sidebar

1. **The right sidebar has no Automations item; automations are set up, listed and removed in the chat.**
   - The user asked for it. The rail is now Inbox | Memos, Bookmarks, Files | Scripts. The tab, its form, the "New automation" palette command, their styles, strings, the `s-repeat` icon and the `auto:remove` channel are gone.
   - The scheduler, the stored automations and the Dispatcher's `create_automation`, `list_automations` and `remove_automation` are unchanged. The tab was the only screen to switch off, run now, change or delete a plain automation; the Dispatcher tools cover adding, listing and removing.
   - A saved or palette link to the old tab opens the inbox (`insTabOf`).
2. **A bot trigger's Edit opens the bot's settings.**
   - Bot Home's planned rows and a trigger chip's Edit opened the trigger in the Automations tab; they now open the bot dialog, which lists and changes the bot's triggers. The chip menu keeps On and Run now.
   - Rejected: a new automations screen (out of scope, the user did not ask for one).
3. **The e2e flows add automations through `auto:add`.**
   - The flows that test firing (schedule, merge, CI failure) keep their checks and no longer use the form; the flow about changing one from its card is gone with the card. The README picture of the tab and its shot are removed.

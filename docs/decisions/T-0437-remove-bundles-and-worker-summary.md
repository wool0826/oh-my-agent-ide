# T-0437: Removing "Across repositories" and the Worker's Summary tab

1. **"Across repositories" is the task bundle, and all of it goes.**
   - Removed: the Dispatcher's `bundle` field on `create_task`, the inbox section with "Merge N in order", the merge
     queue's bundle groups (ordering by creation and leaving together), `shared/bundle.ts`, the fake agent's
     `bundle=` option, the strings, styles, tests and the manual checklist row. Changes 126.
   - A task's saved `bundle` and a queue entry's saved `group` are left in old state files and ignored.
   - A queue line saved as "left because an earlier PR of its bundle left" is dropped when the state loads
     (`knownQueue`): it can no longer be named, and it only said why a PR left.

2. **The Worker's Summary tab goes with its "This week" view.**
   - The week's look back (time lines, permission decisions, totals) was a switch inside the tab and had no other
     way in, so it went too. The records it read (each task's status history and permission decisions) stay: the
     lessons read them.
   - There was no model call behind the Summary: it was drawn from the tasks' stored fields, so no prompt changed.
   - Rejected: moving the task detail elsewhere. The request was to remove the feature, not to rehome it.

3. **What opened the Summary now opens the conversation, or nothing.**
   - A past task found in the palette opens its Worker on its conversation.
   - The inspector's Tasks list stays as it was, but its rows no longer open anything, so they lose their hover,
     ring and keyboard stop. Their links and the cancel button still work.
   - A Summary tab saved as the last screen, in either pane, opens on the conversation (the tab lists already fell
     back to chat for an unknown tab).

# T-0423: The Dispatcher pins the target and scope of short requests

1. **A short (≤ 60 characters) or pointing (≤ 200 characters with "this", "after", "the new one", 이거, 방금 …) message, or one with a picture, reaches the Dispatcher with a "[Request target]" list (`shared/requestScope.ts`).**
   - Most likely first: attached pictures, the last finished task (24 h), up to 3 other recent tasks, the open screen the window sends with the message.
   - A message with "[Mentioned]" or one answering a decision card gets none: its target is named already.
   - "that", "it", "here" are left out of the pointing words: in English they are mostly not pointing and would add the list to most long messages.
2. **create_task takes `scope` (target, change, keep); the app shows it in the chat as one Dispatcher line before the handout and puts it first in the Worker's prompt.**
   - A tool field instead of a prompt-only rule, so the line always has the same shape, the Worker reads what to leave alone, and fake-script e2e can lock it.
   - The Dispatcher goes ahead without asking; a decision card only when two or more targets are about equally likely (rule 18).
3. **The only narrowing: a task adds or removes screen elements only where the request asks for it.**
   - Workers may still make closely related improvements and report them (the 12-05 removal of "do only exactly what was said" stands).

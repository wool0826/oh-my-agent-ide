# T-0585: Tests for the hold paths, and the hand-out card of a task held near the usage limit

1. **The three hold paths are tested on the Worker manager, not through the fake agent.**
   - `test/workers.test.ts`: a task released by `after_task_id`, a message to a Worker whose task is held, and the
     held messages on a retry of the queue; `test/dispatcher.test.ts`: the hold note in the create_task result.
   - Why: these tests call the same manager and tool code the app runs, with only the session's `send` replaced;
     the fake agent would need a new way to bind a held task to a Worker that nothing else uses.
   - Each test was run with its fix taken out and failed.

2. **The hand-out card in the chat reads "limit · 11:33 PM" for a task held near the usage limit (follows T-0579).**
   - It read "Waiting for limit", the words for a limit that was reached, with no time; the chat event with the
     time is not drawn once the card stands for it. The queue row already had the reason and time.
   - Only the card's row changed; the status label used on the board and the Worker view (`queuedLabel`) is as it was.
   - The fake Dispatcher's own reply ("queued with no Worker yet") is the same for one task or several and is not
     what the real Dispatcher is told: that is the create_task result, which carries the hold note.

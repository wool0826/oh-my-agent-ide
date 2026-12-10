348. **A Dispatcher reply of only NOOP is never shown, in any turn** (T-0289).
   - A reply that is only `NOOP` (whitespace, quotes, code or bold marks around it ignored) is dropped before it is stored, so there is no chat bubble, unread mark or phone message. The rule is `isNoopReply` in `shared/noopReply.ts`.
   - Before, only a turn the Dispatcher started by itself hid it. A NOOP still showed when the flag for that turn was already cleared, for example when the user wrote during the automatic turn. The user does not want to see it at all.
   - A reply that only mentions NOOP among other words is still shown.
   - Rejected: hiding it in the window only. The reply would still be stored, counted as unread and sent to the phone.

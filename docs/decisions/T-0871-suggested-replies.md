# T-0871: Suggested reply buttons under a Dispatcher message

The user picked the place (a row under the message, gone once answered) from a mock-up, and asked that a typed message is
never taken as the answer by the app itself.

1. **The buttons come from a board tool, `suggest_replies`, not from a marker in the answer.**
   - Nothing has to be stripped, so no raw markup can reach the chat, the history, a notification or the phone, and text
     quoted from a Worker, a file or a page cannot make a button. A malformed call is refused with the reason.
   - They go under the last message of the turn, once it ended well. The turn's last words are only known then.
   - Rejected: a marker (`[[reply: …]]`) in the text; a quoted one would count, and a cut-off one would show.
2. **An item has `replies` only while they can be pressed; closing takes the field off.**
   - So a second press, a late one from the phone and one after a restart all find nothing to send, and each message keeps
     its own state on disk with the chat.
3. **A press is `dispatcher.send` with the `[Reply to Dispatcher]` quote, as the Reply button sends.**
   - While the Dispatcher is busy it waits as any message does. It takes no chips or files from the message box, and a
     draft stays. The focus goes to the box.
4. **A reply to the message closes its buttons, also when it asks something back.**
   - The user's rule: a message sent with the reply function on it is its answer. After a question back the Dispatcher can
     put new buttons under its next message.
5. **A plain message closes nothing. `[Open reply buttons]` lists the open ones, and `close_replies` closes one.**
   - Follows T-0237: the list is made by the same function as `[Open decision cards]`, with the same check that a user's
     message started the turn.
   - `answered: true` also files the user's message under the one it answered (`replyTo`). It is the newest one after the
     buttons with the words the turn answers; one that already replies to something else stays there.
   - `answered: false` takes away buttons that became moot, in any turn.
6. **Buttons left open: at most three messages, a day at most, and none after the conversation is cleared.**
   - A fourth closes the oldest, and the same buttons asked again close the earlier ones. They go without a word.
   - Rejected: closing them on every restart, since what they ask is often still waiting then.
7. **No buttons in a turn that posted a decision card.**
   - A reply to a message of that turn answers the card (T-0237), so a press could have answered the wrong question.
8. **On the phone they are inline buttons under the same answer (`s:<chat item>:<place>`).**
   - An answer with buttons waits for the end of its turn to go out, so that it goes once and complete.
   - None are sent while messages from the phone are switched off, as a press is one.

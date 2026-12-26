# T-0650: who a chat message is from, and result titles of three lines

The two picks of T-0632: "name line" (이름 줄) and "three-line title" (세 줄 제목).

1. **The sender is a field of the message (`ChatItem.by`), set when it is made.**
   - An automation's and a bot's message keep `kind: 'user'` and their full text: what the Dispatcher hears, its recap and the search do not change. Rejected: a chat kind of its own, which every reader of the user's messages would have to learn.
   - A message without the field shows as it did, the user's bubble or an unnamed answer. Nobody is guessed from a text that starts with "[Automation: …]".
   - The name is stored, not looked up, so a line still says who it was after the bot is removed.
2. **The line leaves out the header the app writes for the Dispatcher.**
   - `senderWords` (`shared/sender.ts`) takes it off only from a message whose field says it was sent by an automation or a bot.
   - An automation whose title is only its text's first line is called "Automation" (자동 실행), so the text is not there twice.
   - What set it off and a one-line request share a line; a longer request keeps its lines.
   - It has no bookmark button, like the other lines in the middle of the chat. Older bubbles keep theirs.
3. **What the Dispatcher says in a bot's turn has the bot's name over it, once for answers in a row.**
   - Also its notes to the user and the scope line, through one function (`Dispatcher.said`). The user's question to a bot stays their own bubble.
   - A reply to such an answer still quotes the Dispatcher: that is what the model reads.
   - An automation's answer has no name: the Dispatcher itself gives it.
4. **A result's time opens the line under its title, and its buttons float over the title's end.**
   - The title has the row's full width and up to three lines; the app's tooltip for cut text shows the rest, on hover and on focus. No script measures it.
   - Changes the place of the time while the buttons show: it no longer hides. The task's card in the chat is as before.

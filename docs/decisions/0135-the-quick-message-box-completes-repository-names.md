135. **The quick message box completes repository names, takes files, and remembers what was sent.**
    - **Why:** the box of decision 123 took one plain line. Naming the repository meant typing its whole name from memory, a file could not go with the message, and a request repeated often was typed again each time.
    - **`@` completion** (`completeRepo` in `shared/quickInput.ts`): while the caret is at the end of an `@word` that starts a registered repository's name, the name is shown beside the field and Tab takes it. Of several that fit, the shortest wins. A word after other text without a space ("me@bi") is not one.
    - **Files:** dropped on the box, they go with the message as paths, exactly as in the chat; a pill says how many, and a click on it clears them.
    - **Sent lines:** the last ten lines sent from the box are kept by its page. Up and Down go through them and come back to the line being typed.
    - **Still one line.** A multi-line request, a reply to a message or a look at the answer belongs in the window.
    - **Built with the app:** the box's script is now TypeScript bundled like the main page (`src/renderer/quick.ts`), so it shares rules with the rest and is type-checked.
